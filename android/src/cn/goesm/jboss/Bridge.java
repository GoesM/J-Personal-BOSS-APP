package cn.goesm.jboss;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

/** WebView and SAF adapter. The only page that receives this interface is the packaged application. */
public final class Bridge {
    private final MainActivity activity;
    private final WebView web;
    private final Storage storage;
    private final SharedPreferences preferences;
    private final ExecutorService workers=Executors.newFixedThreadPool(3);
    private final Map<String,byte[]> blobs=new ConcurrentHashMap<>();
    private final Map<String,String> results=new ConcurrentHashMap<>();
    private final Map<String,Integer> positions=new HashMap<>();
    private static final int EXPORT=5101, IMPORT=5102;
    private String picker;
    private JSONObject outgoing;
    private volatile boolean closed;
    Bridge(MainActivity a,WebView v){
        activity=a;web=v;
        preferences=a.getSharedPreferences("libraries",Context.MODE_PRIVATE);
        storage=new Storage(a,this::out,this::in);
        try{storage.clearTemp();}catch(IOException ignored){}
    }
    private JSONObject out(byte[] bytes){
        String id=UUID.randomUUID().toString();
        blobs.put(id,bytes);
        try{return new JSONObject().put("blobId",id).put("size",bytes.length);}
        catch(JSONException e){throw new IllegalArgumentException();}
    }
    private byte[] in(JSONObject obj){
        byte[] b=blobs.remove(obj.optString("blobId"));
        if(b==null)throw new IllegalArgumentException("二进制数据已失效");
        return b;
    }
    @JavascriptInterface public void start(String id,int length){
        if(length<0||length>134217728)throw new IllegalArgumentException("附件过大");
        blobs.put(id,new byte[length]);positions.put(id,0);
        if(length==0)positions.remove(id);
    }
    @JavascriptInterface public void append(String id,String text){
        byte[] b=Base64.decode(text,Base64.NO_WRAP),target=blobs.get(id);
        int off=positions.get(id);
        System.arraycopy(b,0,target,off,b.length);
        if(off+b.length==target.length)positions.remove(id);
        else positions.put(id,off+b.length);
    }
    @JavascriptInterface public void release(String id){blobs.remove(id);}
    @JavascriptInterface public String chunk(String id,int off){
        byte[] b=blobs.get(id);
        return Base64.encodeToString(b,off,Math.min(196608,b.length-off),Base64.NO_WRAP);
    }
    @JavascriptInterface public String take(String id){return results.remove(id);}
    private String reply(Object value,Throwable err){
        try{
            if(err==null)return new JSONObject().put("ok",true).put("value",value==null?JSONObject.NULL:value).toString();
            String code=err instanceof NoSuchFileException?"ENOENT":err instanceof FileAlreadyExistsException?"EEXIST":"EIO";
            String msg=err.getMessage();
            if(err instanceof android.database.sqlite.SQLiteConstraintException)msg="名称已存在或关联数据有误";
            else if(err instanceof android.database.SQLException)msg="数据读写失败，请检查数据库格式和剩余空间。";
            if(msg==null||msg.length()>220)msg="操作未完成，请检查可用空间和文件权限。";
            return new JSONObject().put("ok",false).put("error",msg).put("code",code).toString();
        }catch(Exception e){return "{\"ok\":false,\"error\":\"数据格式错误\"}";}
    }
    @JavascriptInterface public synchronized String call(String op,String data){
        try{
            if(closed)throw new IOException("应用正在退出");
            JSONObject args=new JSONObject(data);
            switch(op){
                case "current":return reply(preferences.getString("active",Storage.DEFAULT),null);
                case "activate":{
                    String dir=Storage.checkDir(args.getString("dir"));
                    SharedPreferences.Editor edit=preferences.edit().putString("active",dir);
                    if(args.has("label"))edit.putString(dir,args.getString("label"));
                    if(!edit.commit())throw new IOException("无法保存数据目录设置");
                    return reply(null,null);
                }
                case "icon":return reply(activity.getIcon(),null);
                case "setIcon":activity.setIcon(args.getString("type"));return reply(activity.getIcon(),null);
                default:return reply(storage.call(op,args),null);
            }
        }catch(Exception e){return reply(null,e);}
    }
    private void finish(String id,Object result,Exception err){
        if(closed)return;
        results.put(id,reply(result,err));
        web.post(()->{if(!closed)web.evaluateJavascript("window.bossReady("+JSONObject.quote(id)+")",null);});
    }
    @JavascriptInterface public void enqueue(String id,String op,String data){
        if(closed)return;
        workers.execute(()->{
            try{
                JSONObject a=new JSONObject(data);
                switch(op){
                    case "send":finish(id,Net.send(a,a.isNull("body")?null:in(a.getJSONObject("body")),this::out),null);return;
                    case "route":finish(id,Net.route(a.getString("url")),null);return;
                    case "external":{
                        Uri uri=Uri.parse(a.getString("url"));
                        if(!"https".equals(uri.getScheme())||!Arrays.asList("github.com","api-docs.deepseek.com","platform.deepseek.com").contains(uri.getHost()))
                            throw new IOException("无效帮助链接");
                        activity.startActivity(new Intent(Intent.ACTION_VIEW,uri));break;
                    }
                    case "choose":case "export":case "guide":
                        activity.runOnUiThread(()->pick(id,op,a));return;
                    default:throw new IOException("不支持此操作");
                }
                finish(id,true,null);
            }catch(Exception e){finish(id,null,e);}
        });
    }
    private void pick(String id,String op,JSONObject a){
        try{
            if(closed)return;
            if(op.equals("guide")){
                WebView guide=new WebView(activity);
                guide.getSettings().setBlockNetworkLoads(true);
                guide.getSettings().setAllowFileAccess(false);
                guide.getSettings().setAllowContentAccess(false);
                guide.setWebViewClient(new WebViewClient());
                try(InputStream in=activity.getAssets().open("guide.html")){
                    ByteArrayOutputStream out=new ByteArrayOutputStream();Storage.copy(in,out);
                    guide.loadDataWithBaseURL(null,out.toString("UTF-8"),"text/html","UTF-8",null);
                }
                new AlertDialog.Builder(activity).setView(guide).setPositiveButton("关闭",null)
                    .setOnDismissListener(d->guide.destroy()).show();
                finish(id,true,null);return;
            }
            if(picker!=null){finish(id,null,new IOException("上次文件操作尚未结束"));return;}
            picker=id;
            if(op.equals("export")){
                outgoing=a;
                activity.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE,a.getString("name")),EXPORT);
                return;
            }
            List<String> paths=new ArrayList<>(),names=new ArrayList<>();
            paths.add(Storage.DEFAULT);names.add("默认目录");
            for(String dir:preferences.getAll().keySet()){
                if(dir.startsWith("/data/")&&!dir.equals(Storage.DEFAULT)){paths.add(dir);names.add(preferences.getString(dir,dir));}
            }
            String current=preferences.getString("active",Storage.DEFAULT);
            int idx=paths.indexOf(current);
            if(idx>=0)names.set(idx,names.get(idx)+" · 当前");
            names.add("＋ 新建独立目录");names.add("从 SQLite 备份导入副本…");
            new AlertDialog.Builder(activity).setTitle("本机数据目录")
                .setItems(names.toArray(new String[0]),(d,i)->{
                    try{
                        if(i<paths.size()){picked(new JSONObject().put("dir",paths.get(i)),null);return;}
                        if(i==paths.size()){
                            EditText input=new EditText(activity);input.setHint("目录名称");input.setSingleLine();
                            new AlertDialog.Builder(activity).setTitle("新建数据目录").setView(input)
                              .setPositiveButton("创建",(dialog,which)->{
                                try{String label=input.getText().toString().trim();
                                    if(label.isEmpty()||label.length()>60)throw new IOException("目录名称应为 1–60 个字");
                                    picked(newLibrary(label),null);
                                }catch(Exception e){picked(null,e);}
                              }).setNegativeButton("取消",(dialog,which)->picked(null,null))
                              .setOnCancelListener(dialog->picked(null,null)).show();return;
                        }
                        activity.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),IMPORT);
                    }catch(Exception e){picked(null,e);}
                }).setOnCancelListener(d->picked(null,null)).show();
        }catch(Exception e){picked(null,e);}
    }
    private JSONObject newLibrary(String label)throws Exception{
        String path="/data/"+UUID.randomUUID();
        Files.createDirectory(storage.file(path).toPath());
        return new JSONObject().put("dir",path).put("label",label);
    }
    private void picked(Object value,Exception error){
        String id=picker;picker=null;outgoing=null;
        if(id!=null)finish(id,value,error);
    }
    void onResult(int code,int result,Intent data){
        if((code!=EXPORT&&code!=IMPORT)||picker==null)return;
        Uri uri=data==null?null:data.getData();
        JSONObject file=outgoing;
        workers.execute(()->{
            try{
                if(result!=Activity.RESULT_OK||uri==null){
                    if(file!=null&&file.has("data"))in(file.getJSONObject("data"));
                    picked(code==EXPORT?Boolean.FALSE:null,null);return;
                }
                if(!"content".equals(uri.getScheme()))throw new IOException("请选择系统文件提供程序");
                ContentResolver resolver=activity.getContentResolver();
                if(code==EXPORT){
                    try(OutputStream os=Objects.requireNonNull(resolver.openOutputStream(uri,"wt"))){
                        if(file.has("dir")){
                            storage.backup(file.getString("dir"),os);
                        }else os.write(in(file.getJSONObject("data")));
                    }
                    picked(true,null);
                }else{
                    JSONObject target=newLibrary("导入副本 · "+new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss",Locale.ROOT).format(new Date()));
                    File db=storage.file(target.getString("dir")+"/"+Storage.DB);
                    try(InputStream input=Objects.requireNonNull(resolver.openInputStream(uri));OutputStream os=new FileOutputStream(db)){
                        Storage.copy(input,os);
                    }
                    if(db.length()<100)throw new IOException("不是有效的J人-团队APP数据库");
                    picked(target.put("imported",true),null);
                }
            }catch(Exception e){picked(null,e);}
        });
    }
    synchronized void close(){closed=true;workers.shutdownNow();storage.close();blobs.clear();results.clear();}
}
