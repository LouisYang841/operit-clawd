package clawd_pet;

import android.content.Context;
import android.util.AtomicFile;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;

/** App-private, bounded, atomic storage. Never accepts an arbitrary path from JS. */
final class PetStateStore {
    private static final int MAX = 1024 * 1024;
    // Same lock even if the ToolPkg DEX is reloaded in a different classloader.
    private static final Object LOCK = "clawd_pet.private_state.v1".intern();

    private static String name(String name) throws IOException {
        if (!"settings.json".equals(name) && !"stats.json".equals(name))
            throw new IOException("Unknown state file");
        return name;
    }

    private static AtomicFile file(Context ctx, String name) throws IOException {
        File dir = new File(ctx.getApplicationContext().getFilesDir(), "clawd_pet");
        if (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory())
            throw new IOException("Cannot create private state directory");
        return new AtomicFile(new File(dir, name(name)));
    }

    private static String result(String state, String text) throws Exception {
        JSONObject o = new JSONObject().put("state", state);
        if (text != null) o.put("text", text);
        return o.toString();
    }

    private static String read(AtomicFile f) throws IOException {
        try (FileInputStream in = f.openRead()) {
            return bounded(in);
        } catch (FileNotFoundException e) {
            File base = f.getBaseFile();
            if (!base.exists() && !new File(base.getPath()+".bak").exists()
                    && !new File(base.getPath()+".new").exists()) return null;
            throw e;
        }
    }

    private static String bounded(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
            if (out.size() + n > MAX) throw new IOException("State exceeds 1 MiB");
            out.write(buf, 0, n);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    static String readPrivate(Context ctx, String name) throws Exception {
        synchronized (LOCK) {
            String raw = read(file(ctx, name));
            return result(raw == null ? "absent" : "loaded", raw);
        }
    }

    static String writePrivate(Context ctx, String name, String raw, boolean onlyIfAbsent) throws Exception {
        synchronized (LOCK) {
            AtomicFile f = file(ctx, name);
            if (onlyIfAbsent && read(f) != null) return result("exists", null);
            byte[] data = raw.getBytes(StandardCharsets.UTF_8);
            if (data.length > MAX) throw new IOException("State exceeds 1 MiB");
            new JSONObject(raw); // Never commit malformed/non-object JSON.
            FileOutputStream out = f.startWrite();
            try {
                out.write(data);
                f.finishWrite(out);
            } catch (Exception e) {
                f.failWrite(out);
                throw e;
            }
            // AtomicFile reports certain filesystem failures through logging;
            // read back before reporting success to the settings UI.
            if (!raw.equals(read(f))) throw new IOException("Private state verification failed");
            return result("saved", null);
        }
    }

    static String readLegacy(String name, boolean oldest) throws Exception {
        File f = new File(oldest ? "/sdcard/Download/Operit/plugins/com.clawd.desk"
                : "/sdcard/Download/Operit/plugins/clawd_pet", name(name));
        try (FileInputStream in = new FileInputStream(f)) {
            return result("loaded", bounded(in));
        } catch (FileNotFoundException e) {
            // External storage access is not proof that the file is absent.
            // JS can try Tools.Files as a second read-only migration path.
            return result("unavailable", null);
        }
    }

    private PetStateStore() {}
}
