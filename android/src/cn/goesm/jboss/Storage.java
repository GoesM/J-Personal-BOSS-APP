package cn.goesm.jboss;

import android.database.*;
import android.database.sqlite.*;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.content.Context;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.function.Function;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

final class Storage {
    private final Context context;
    private final File root;
    private final Map<Integer, SQLiteDatabase> connections=new HashMap<>();
    private int next;
    private final Function<byte[],JSONObject> binary;
    private final Function<JSONObject,byte[]> bytes;
    private static final String KEY="boss.credential.v1";
    static final String DB="J-Team-Leader.sqlite";
    static final String DEFAULT="/data/main";
    Storage(Context c,Function<byte[],JSONObject> send,Function<JSONObject,byte[]> read){
        context=c; binary=send; bytes=read;
        root=new File(c.getFilesDir(),"boss");
        for(String directory:new String[]{"profile","data/main","tmp"})new File(root,directory).mkdirs();
    }
    File file(String name) throws IOException {
        if(!name.matches("/(data|tmp|profile)/.+")||name.indexOf('\0')>=0)
            throw new IOException("无效的应用路径");
        File f=new File(root,name.substring(1)).getCanonicalFile();
        if(!f.getPath().startsWith(root.getCanonicalPath()+File.separator))throw new IOException("不能访问应用目录外的文件");
        return f;
    }
    static String checkDir(String dir) throws IOException {
        if(!dir.matches("/data/(main|[a-f0-9-]{36})"))throw new IOException("数据目录无效");
        return dir;
    }
    private SecretKey key() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(KEY))return (SecretKey)store.getKey(KEY,null);
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return gen.generateKey();
    }
    private Object crypt(JSONObject a,boolean seal) throws Exception {
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        if(seal){
            c.init(Cipher.ENCRYPT_MODE,key());
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            out.write(c.getIV());
            out.write(c.doFinal(a.getString("text").getBytes("UTF-8")));
            return binary.apply(out.toByteArray());
        }
        byte[] data=bytes.apply(a.getJSONObject("data"));
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,data,0,12));
        return new String(c.doFinal(data,12,data.length-12),"UTF-8");
    }
    private Object image(JSONObject a,boolean avatar) throws Exception {
        byte[] data=bytes.apply(a.getJSONObject("data"));
        BitmapFactory.Options opts=new BitmapFactory.Options();
        opts.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(data,0,data.length,opts);
        if(avatar&&(opts.outWidth!=256||opts.outHeight!=256))throw new IOException("头像须为 256 × 256 像素");
        if(opts.outWidth<1||opts.outHeight<1)return null;
        opts.inJustDecodeBounds=false;
        int edge=Math.max(opts.outWidth,opts.outHeight);
        opts.inSampleSize=1;
        while(edge/opts.inSampleSize>960)opts.inSampleSize*=2;
        Bitmap img=BitmapFactory.decodeByteArray(data,0,data.length,opts);
        if(img==null){if(avatar)throw new IOException("头像解码失败");return null;}
        if(avatar){img.recycle();return true;}
        float scale=Math.min(1f,480f/Math.max(img.getWidth(),img.getHeight()));
        Bitmap small=Bitmap.createScaledBitmap(img,Math.max(1,Math.round(img.getWidth()*scale)),Math.max(1,Math.round(img.getHeight()*scale)),true);
        if(small!=img)img.recycle();
        ByteArrayOutputStream output=new ByteArrayOutputStream();
        small.compress(Bitmap.CompressFormat.PNG,100,output);
        small.recycle();
        return binary.apply(output.toByteArray());
    }
    private static void remove(File f) throws IOException {
        File[] kids=f.listFiles();
        if(kids!=null)for(File k:kids)remove(k);
        Files.deleteIfExists(f.toPath());
    }
    void clearTemp() throws IOException {
        File[] entries=new File(root,"tmp").listFiles();
        if(entries!=null)for(File f:entries)remove(f);
    }
    Object call(String op,JSONObject a) throws Exception {
        switch(op){
            case "seal": case "unseal":return crypt(a,"seal".equals(op));
            case "digest": return binary.apply(MessageDigest.getInstance("SHA-256").digest(bytes.apply(a.getJSONObject("data"))));
            case "verify":case "thumb":return image(a,"verify".equals(op));
            case "open":{
                String name=a.getString("file");
                if(!name.endsWith("/"+DB))throw new IOException("数据库名称无效");
                checkDir(name.substring(0,name.lastIndexOf('/')));
                SQLiteDatabase d=SQLiteDatabase.openOrCreateDatabase(file(name),null);
                d.setForeignKeyConstraintsEnabled(true);
                connections.put(++next,d);
                return next;
            }
            case "close":{SQLiteDatabase db=connections.remove(a.getInt("id"));if(db!=null)db.close();return null;}
            case "db":
                try{return sql(a);}catch(Exception e){
                    if((context.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0)
                        android.util.Log.e("BossDB",a.optString("sql").substring(0,Math.min(a.optString("sql").length(),70))+" "+e.getClass().getSimpleName());
                    throw e;
                }
            case "asset":{
                String name=a.getString("name");
                if(!name.matches("desktop/archive-slide\\.pptx|node_modules/pdfjs-dist/(cmaps|standard_fonts)/[\\w.-]+"))throw new IOException("资源名称无效");
                try(InputStream in=context.getAssets().open(name)){
                    ByteArrayOutputStream out=new ByteArrayOutputStream();copy(in,out);return binary.apply(out.toByteArray());
                }
            }
        }
        String name=a.getString("name");
        File f=file(name);
        switch(op){
            case "stat":return !f.exists()?null:new JSONObject().put("dir",f.isDirectory()).put("size",f.length()).put("mtimeMs",f.lastModified());
            case "list":return new JSONArray(Arrays.asList(Objects.requireNonNull(f.list())));
            case "read":
                if(f.length()>134217728)throw new IOException("单个临时文件超过 128 MiB");
                return binary.apply(Files.readAllBytes(f.toPath()));
            case "write":{
                byte[] b=bytes.apply(a.getJSONObject("data"));
                if(a.optBoolean("exclusive"))Files.write(f.toPath(),b,StandardOpenOption.CREATE_NEW);
                else Files.write(f.toPath(),b);
                break;
            }
            case "move":Files.move(f.toPath(),file(a.getString("to")).toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);break;
            case "mkdir":
                if(a.optBoolean("recursive"))Files.createDirectories(f.toPath());
                else Files.createDirectory(f.toPath());
                break;
            case "rm":
                if(a.optBoolean("recursive")){
                    if(!f.getPath().startsWith(new File(root,"tmp").getCanonicalPath()+File.separator))throw new IOException("只能清理临时目录");
                    remove(f);
                }else if(a.optBoolean("force"))Files.deleteIfExists(f.toPath());
                else Files.delete(f.toPath());
                break;
            default:throw new IOException("未知存储操作");
        }
        return null;
    }
    void backup(String dir, OutputStream output) throws Exception {
        File source=file(checkDir(dir)+"/"+DB);
        File snapshot=file("/tmp/"+UUID.randomUUID()+".sqlite");
        try{
            try(SQLiteDatabase db=SQLiteDatabase.openDatabase(source.getPath(),null,SQLiteDatabase.OPEN_READWRITE)){
                db.execSQL("VACUUM INTO ?",new Object[]{snapshot.getPath()});
            }
            try(InputStream input=new FileInputStream(snapshot)){copy(input,output);}
        }finally{Files.deleteIfExists(snapshot.toPath());}
    }
    static void copy(InputStream in,OutputStream out) throws IOException {
        byte[] buf=new byte[65536];
        for(int n;(n=in.read(buf))!=-1;)out.write(buf,0,n);
    }
    private Object sql(JSONObject a) throws Exception {
        SQLiteDatabase db=connections.get(a.getInt("id"));
        if(db==null)throw new IOException("数据目录已关闭");
        String sql=a.getString("sql").trim();
        switch(sql){
            case "BEGIN IMMEDIATE":db.beginTransaction();return null;
            case "COMMIT":db.setTransactionSuccessful();db.endTransaction();return null;
            case "ROLLBACK":if(db.inTransaction())db.endTransaction();return null;
            case "PRAGMA busy_timeout=3000":return null;
        }
        JSONArray values=a.getJSONArray("params");
        if(sql.equals("VACUUM INTO ?")){
            String dest=values.getString(0);
            if(!dest.matches("/data/[a-z0-9-]+/J-Team-Leader\\.sqlite\\.v[0-9]+-[a-f0-9-]+\\.bak"))throw new IOException("无效备份位置");
            db.execSQL(sql,new Object[]{file(dest).getPath()});return null;
        }
        if(!sql.matches("(?is)^(SELECT |INSERT |UPDATE |DELETE |CREATE (TABLE|INDEX|TRIGGER) (IF NOT EXISTS )?|PRAGMA (application_id|user_version)\\b).*"))
            throw new IOException("数据操作不受支持");
        if(!a.getBoolean("query")){
            Object[] args=new Object[values.length()];
            for(int i=0;i<args.length;i++){
                Object v=values.get(i);
                args[i]=v==JSONObject.NULL?null:v instanceof JSONObject?bytes.apply((JSONObject)v):v;
            }
            db.execSQL(sql,args);return null;
        }
        String[] params=new String[values.length()];
        for(int i=0;i<params.length;i++)params[i]=values.getString(i);
        JSONArray records=new JSONArray();
        try(Cursor c=db.rawQuery(sql,params)){
            // Android's default 2 MiB window is too small for original documents.
            if(c instanceof SQLiteCursor&&sql.matches("(?is).*(bytes|model|SELECT \\*|metadata|baseline).*"))
                ((SQLiteCursor)c).setWindow(new CursorWindow("boss",68L*1024*1024));
            while(c.moveToNext()){
                JSONObject row=new JSONObject();
                for(int i=0;i<c.getColumnCount();i++){
                    Object value;
                    switch(c.getType(i)){
                        case Cursor.FIELD_TYPE_NULL:value=JSONObject.NULL;break;
                        case Cursor.FIELD_TYPE_INTEGER:value=c.getLong(i);break;
                        case Cursor.FIELD_TYPE_FLOAT:value=c.getDouble(i);break;
                        case Cursor.FIELD_TYPE_BLOB:value=binary.apply(c.getBlob(i));break;
                        default:value=c.getString(i);
                    }
                    row.put(c.getColumnName(i),value);
                }
                records.put(row);
            }
        }
        return records;
    }
    void close(){for(SQLiteDatabase db:connections.values())db.close();connections.clear();}
}
