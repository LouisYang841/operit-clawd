package clawd_pet;

import android.graphics.BitmapFactory;
import org.json.JSONObject;
import java.io.*;
import java.util.*;
import java.util.zip.*;
import java.text.Normalizer;
import java.security.MessageDigest;

/** Data-only ZIP import. Never extracts using untrusted archive paths. */
final class PetPackArchive {
    private static final long LIMIT = 64L * 1024 * 1024;
    static String prepare(String root) throws Exception {
        File base = new File(root).getCanonicalFile();
        File zip = new File(base, "pet-import.zip");
        if (!zip.isFile()) return "";
        if (zip.length() > LIMIT) throw new IOException("ZIP exceeds 64 MiB");
        File library = new File(base,"petpacks");
        if (!library.isDirectory() && !library.mkdirs()) throw new IOException("Cannot create petpacks");
        if (!library.getCanonicalFile().getParentFile().equals(base)) throw new IOException("Invalid petpacks directory");
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(zip)) { byte[] b=new byte[8192]; int n; while((n=in.read(b))!=-1) md.update(b,0,n); }
        StringBuilder key = new StringBuilder(); for(byte b:md.digest()) key.append(String.format(Locale.ROOT,"%02x", b & 255));
        String id = key.toString(); File dest=new File(library,id);
        if (new File(dest,"package.json").isFile()) return id;
        File stage=new File(library,"tmp-"+UUID.randomUUID());
        if (!stage.mkdir()) throw new IOException("Cannot stage import");
        try (ZipFile z=new ZipFile(zip)) {
            Map<String,ZipEntry> entries=new LinkedHashMap<>(); Set<String> folded=new HashSet<>();
            List<String> dsh=new ArrayList<>(), codex=new ArrayList<>(); long total=0;
            Enumeration<? extends ZipEntry> it=z.entries(); int count=0;
            while(it.hasMoreElements()) {
                ZipEntry e=it.nextElement(); String name=e.getName();
                if (++count>256 || name.length()>512 || name.startsWith("/") || name.indexOf('\\')>=0 || name.indexOf(':')>=0 || name.indexOf('\0')>=0) throw new IOException("Unsafe ZIP entry");
                String clean=e.isDirectory() && name.endsWith("/")?name.substring(0,name.length()-1):name;
                for(String part:clean.split("/",-1)) if(part.isEmpty()||part.equals(".")||part.equals("..")) throw new IOException("Unsafe ZIP path");
                if(!folded.add(Normalizer.normalize(clean,Normalizer.Form.NFC).toLowerCase(Locale.ROOT))) throw new IOException("Duplicate ZIP path");
                if(e.getSize()<0 || e.getSize()>LIMIT || (total+=e.getSize())>LIMIT) throw new IOException("ZIP expanded size exceeded");
                if(e.getMethod()!=ZipEntry.STORED && e.getMethod()!=ZipEntry.DEFLATED) throw new IOException("Unsupported ZIP compression");
                if(e.isDirectory()) continue;
                entries.put(name,e); String[] parts=name.split("/");
                if(parts.length<=2 && parts[parts.length-1].equals("pack.json")) dsh.add(name);
                if(parts.length<=2 && parts[parts.length-1].equals("pet.json")) codex.add(name);
            }
            List<String> candidates=dsh.isEmpty()?codex:dsh;
            if(candidates.size()!=1) throw new IOException("Expected exactly one pack.json or pet.json");
            String manifestPath=candidates.get(0), prefix=manifestPath.substring(0,manifestPath.lastIndexOf('/')+1);
            JSONObject manifest=new JSONObject(new String(read(z,entries.get(manifestPath),256*1024),"UTF-8"));
            JSONObject images=new JSONObject(); int index=0; long decoded=0;
            for(Map.Entry<String,ZipEntry> entry:entries.entrySet()) {
                String path=entry.getKey(); if(!path.startsWith(prefix)) continue;
                String name=path.substring(prefix.length()), lower=name.toLowerCase(Locale.ROOT);
                if(name.indexOf('/')>=0 || name.startsWith(".") || !(lower.endsWith(".png")||lower.endsWith(".webp"))) continue;
                if(++index>64) throw new IOException("Too many image files");
                byte[] data=read(z,entry.getValue(),16*1024*1024);
                BitmapFactory.Options opts=new BitmapFactory.Options(); opts.inJustDecodeBounds=true;
                BitmapFactory.decodeByteArray(data,0,data.length,opts);
                if(opts.outWidth<1||opts.outHeight<1||opts.outWidth>4096||opts.outHeight>4096||((long)opts.outWidth*opts.outHeight)>4194304L) throw new IOException("Invalid image dimensions: "+name);
                if((decoded+=(long)opts.outWidth*opts.outHeight*4)>96L*1024*1024)throw new IOException("Decoded image budget exceeded");
                boolean png="image/png".equals(opts.outMimeType), webp="image/webp".equals(opts.outMimeType);
                if((!png&&!webp)|| (png!=lower.endsWith(".png"))) throw new IOException("Image type mismatch: "+name);
                if(animated(data,png)) throw new IOException("Animated image not supported: "+name);
                String file="img-"+index+(png?".png":".webp");
                try(FileOutputStream out=new FileOutputStream(new File(stage,file))){out.write(data);}
                images.put(name,new JSONObject().put("file",file).put("w",opts.outWidth).put("h",opts.outHeight));
            }
            JSONObject info=new JSONObject().put("format",dsh.isEmpty()?"codex":"dsh").put("manifest",manifest).put("images",images);
            try(FileOutputStream out=new FileOutputStream(new File(stage,"package.json"))){out.write(info.toString().getBytes("UTF-8"));}
            if(!stage.renameTo(dest)) throw new IOException("Cannot commit import");
            return id;
        } finally { if(stage.exists()){File[] fs=stage.listFiles();if(fs!=null)for(File f:fs)f.delete();stage.delete();} }
    }
    private static byte[] read(ZipFile zip, ZipEntry e, int max) throws IOException {
        if(e.getSize()>max)throw new IOException("Entry exceeds limit: "+e.getName());
        ByteArrayOutputStream out=new ByteArrayOutputStream(); CRC32 crc=new CRC32();
        try(InputStream in=zip.getInputStream(e)){byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>max)throw new IOException("Entry expanded beyond limit");out.write(b,0,n);crc.update(b,0,n);}}
        if(out.size()!=e.getSize()||crc.getValue()!=e.getCrc())throw new IOException("ZIP checksum mismatch");return out.toByteArray();
    }
    private static boolean animated(byte[] b,boolean png) throws IOException {
        int p=png?8:12;
        while(p+8<=b.length){int t=png?p+4:p;String type=new String(b,t,4,java.nio.charset.StandardCharsets.US_ASCII);
            if(type.equals("acTL")||type.equals("ANIM")||type.equals("ANMF"))return true;
            int k=png?p:p+4;long n=0;for(int i=0;i<4;i++)n=(n<<8)|(b[k+(png?i:3-i)]&255);
            long next=p+n+(png?12:8+(n&1));if(next>b.length||next<=p)throw new IOException("Broken image chunk");p=(int)next;
            if(png&&type.equals("IEND"))break;
        }return false;
    }
}
