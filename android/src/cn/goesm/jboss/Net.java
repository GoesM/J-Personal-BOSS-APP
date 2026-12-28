package cn.goesm.jboss;

import org.json.JSONObject;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLHandshakeException;
import javax.net.ssl.SSLPeerUnverifiedException;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.function.Function;
import java.util.zip.GZIPInputStream;

/** HTTPS for the app's API and Git clients. No WebView network access, cookies or redirects. */
final class Net {
    private static final int LIMIT = 128 * 1024 * 1024;
    private static final Set<String> FORBIDDEN = new HashSet<>(Arrays.asList(
            "host", "connection", "content-length", "cookie", "proxy-authorization", "proxy-connection",
            "transfer-encoding", "upgrade", "expect", "keep-alive", "trailer", "te"));
    private static final class RequestError extends IOException {
        RequestError(String text) { super(text); }
    }

    private static URI endpoint(String value) throws RequestError {
        try {
            URI uri = new URI(value);
            if ("https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null &&
                    uri.getRawUserInfo() == null && uri.getFragment() == null &&
                    uri.getPort() != 0 && uri.getPort() <= 65535) return uri;
        } catch (Exception ignored) {}
        throw new RequestError("请输入不含用户名和密码的 HTTPS 地址。");
    }

    private static Proxy system(URI uri) throws RequestError {
        try {
            List<Proxy> choices = ProxySelector.getDefault().select(uri);
            Proxy choice = choices.get(0);
            if (choice.type() == Proxy.Type.DIRECT) return Proxy.NO_PROXY;
            if (choice.address() instanceof InetSocketAddress) return choice;
        } catch (Exception ignored) {}
        throw new RequestError("无法获取系统代理，请检查网络设置或指定代理地址。");
    }

    static String route(String url) throws Exception {
        Proxy proxy = system(endpoint(url));
        if (proxy == Proxy.NO_PROXY) return "DIRECT";
        InetSocketAddress address = (InetSocketAddress)proxy.address();
        String host = address.getHostString();
        if (host.contains(":") && !host.startsWith("[")) host = "[" + host + "]";
        return (proxy.type() == Proxy.Type.SOCKS ? "SOCKS5 " : "PROXY ") + host + ":" + address.getPort();
    }

    private static Proxy proxy(URI url, String selection) throws RequestError {
        if (selection.isEmpty()) return Proxy.NO_PROXY;
        if ("system".equals(selection)) return system(url);
        try {
            URI uri = new URI(selection);
            String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
            boolean socks = scheme.equals("socks5") || scheme.equals("socks5h");
            if ((socks || scheme.equals("http")) && uri.getHost() != null &&
                    uri.getPort() > 0 && uri.getPort() <= 65535 && uri.getRawUserInfo() == null &&
                    uri.getQuery() == null && uri.getFragment() == null &&
                    (uri.getRawPath().isEmpty() || uri.getRawPath().equals("/"))) {
                InetSocketAddress host = new InetSocketAddress(uri.getHost(), uri.getPort());
                return new Proxy(socks ? Proxy.Type.SOCKS : Proxy.Type.HTTP, host);
            }
        } catch (Exception ignored) {}
        throw new RequestError("Android 代理须为 HTTP、SOCKS5 或 SOCKS5H 地址，包含端口且不含账号和密码。");
    }

    private static byte[] read(InputStream raw, String encoding, long size) throws IOException {
        if (raw == null) return new byte[0];
        try (InputStream stream = "gzip".equalsIgnoreCase(encoding) ? new GZIPInputStream(raw) : raw) {
            if (size > LIMIT) throw new RequestError("服务器返回内容超过 128 MB。");
            byte[] chunk = new byte[32768];
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            int count;
            while ((count = stream.read(chunk)) != -1) {
                if (bytes.size() + count > LIMIT) throw new RequestError("服务器返回内容超过 128 MB。");
                bytes.write(chunk, 0, count);
            }
            return bytes.toByteArray();
        }
    }

    static JSONObject send(JSONObject args, byte[] body, Function<byte[], JSONObject> binary) throws Exception {
        HttpsURLConnection conn = null;
        try {
            URI url = endpoint(args.optString("url", ""));
            String method = args.optString("method", "GET").toUpperCase(Locale.ROOT);
            if (!method.equals("POST") && (!method.equals("GET") || (body != null && body.length != 0)))
                throw new RequestError("不支持此请求方式。");
            if (body != null && body.length > LIMIT) throw new RequestError("上传内容超过 128 MB。");
            Proxy route = proxy(url, args.optString("proxy", "system"));
            conn = (HttpsURLConnection)url.toURL().openConnection(route);
            conn.setRequestMethod(method);
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setAllowUserInteraction(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(120000);
            JSONObject headers = args.optJSONObject("headers");
            if (headers != null) {
                for (Iterator<String> names = headers.keys(); names.hasNext();) {
                    String name = names.next(), value = headers.getString(name);
                    if (!name.matches("[a-zA-Z0-9_-]+") || FORBIDDEN.contains(name.toLowerCase(Locale.ROOT)) ||
                            value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0 || value.indexOf(0) >= 0)
                        throw new RequestError("请求头格式无效。");
                    conn.setRequestProperty(name, value);
                }
            }
            if (method.equals("POST")) {
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(body == null ? 0 : body.length);
                try (OutputStream out = conn.getOutputStream()) { if (body != null) out.write(body); }
            }
            int status = conn.getResponseCode();
            if (status >= 300 && status < 400)
                throw new RequestError("服务器要求重定向。请直接填写最终 HTTPS 地址。");
            JSONObject responseHeaders = new JSONObject();
            for (Map.Entry<String,List<String>> entry : conn.getHeaderFields().entrySet()) {
                if (entry.getKey() == null) continue;
                String name = entry.getKey().toLowerCase(Locale.ROOT);
                if (name.equals("set-cookie") || name.equals("set-cookie2")) continue;
                responseHeaders.put(name, String.join(", ", entry.getValue()));
            }
            byte[] bytes = read(status >= 400 ? conn.getErrorStream() : conn.getInputStream(),
                    conn.getContentEncoding(), conn.getContentLengthLong());
            return new JSONObject().put("status", status).put("headers", responseHeaders).put("bytes", binary.apply(bytes));
        } catch (RequestError e) { throw e; }
        catch (SSLHandshakeException | SSLPeerUnverifiedException e) { throw new IOException("HTTPS 证书或安全连接校验失败。"); }
        catch (SocketTimeoutException e) { throw new IOException("网络请求超时，请检查网络或代理。"); }
        catch (Exception e) { throw new IOException("无法完成 HTTPS 请求，请检查网络、代理或服务地址。"); }
        finally { if (conn != null) conn.disconnect(); }
    }
}
