package org.gradle.wrapper;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Small bootstrap entry point used by this starter when the full Gradle wrapper JAR is unavailable. */
public final class GradleWrapperMain {
    private GradleWrapperMain() {}

    public static void main(String[] args) throws Exception {
        Path jarPath = Paths.get(GradleWrapperMain.class.getProtectionDomain()
                .getCodeSource().getLocation().toURI()).toAbsolutePath();
        Path project = jarPath.getParent().getParent().getParent();
        Path propsPath = project.resolve("gradle/wrapper/gradle-wrapper.properties");
        Properties props = new Properties();
        try (InputStream in = Files.newInputStream(propsPath)) { props.load(in); }

        String distributionUrl = props.getProperty("distributionUrl", "").trim();
        if (distributionUrl.isEmpty()) throw new IllegalStateException("distributionUrl ausente em gradle-wrapper.properties");
        String version = extractVersion(distributionUrl);
        Path bootstrap = project.resolve(".gradle-bootstrap");
        Path gradleHome = bootstrap.resolve("gradle-" + version);
        Path gradleBin = gradleHome.resolve(isWindows() ? "bin/gradle.bat" : "bin/gradle");

        if (!Files.isRegularFile(gradleBin)) {
            Files.createDirectories(bootstrap);
            Path zip = bootstrap.resolve("gradle-" + version + "-bin.zip");
            System.out.println("Baixando a distribuição oficial Gradle " + version + "...");
            URL url = URI.create(distributionUrl.replace("\\:", ":")).toURL();
            try (InputStream in = url.openStream()) {
                Files.copy(in, zip, StandardCopyOption.REPLACE_EXISTING);
            }
            unzipSafely(zip, bootstrap);
            Files.deleteIfExists(zip);
        }
        if (!Files.isRegularFile(gradleBin)) throw new IOException("Distribuição Gradle não encontrada após extração: " + gradleBin);

        List<String> command = new ArrayList<>();
        if (isWindows()) {
            command.add("cmd.exe"); command.add("/c"); command.add(gradleBin.toString());
        } else {
            gradleBin.toFile().setExecutable(true);
            command.add(gradleBin.toString());
        }
        for (String arg : args) command.add(arg);
        Process process = new ProcessBuilder(command).directory(project.toFile()).inheritIO().start();
        System.exit(process.waitFor());
    }

    private static String extractVersion(String url) {
        String file = url.substring(url.lastIndexOf('/') + 1);
        String prefix = "gradle-";
        String suffix = "-bin.zip";
        if (!file.startsWith(prefix) || !file.endsWith(suffix))
            throw new IllegalArgumentException("Formato de distributionUrl não suportado: " + url);
        return file.substring(prefix.length(), file.length() - suffix.length());
    }

    private static boolean isWindows() {
        return System.getProperty("os.name", "").toLowerCase().contains("win");
    }

    private static void unzipSafely(Path zip, Path destination) throws IOException {
        Path root = destination.toAbsolutePath().normalize();
        try (ZipInputStream in = new ZipInputStream(Files.newInputStream(zip))) {
            ZipEntry entry;
            byte[] buffer = new byte[32768];
            while ((entry = in.getNextEntry()) != null) {
                Path output = root.resolve(entry.getName()).normalize();
                if (!output.startsWith(root)) throw new IOException("Entrada ZIP fora do diretório permitido.");
                if (entry.isDirectory()) Files.createDirectories(output);
                else {
                    Files.createDirectories(output.getParent());
                    try (var out = Files.newOutputStream(output)) {
                        int read;
                        while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
                    }
                }
                in.closeEntry();
            }
        }
    }
}
