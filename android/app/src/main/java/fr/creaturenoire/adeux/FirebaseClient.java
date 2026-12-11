package fr.creaturenoire.adeux;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;

/** Client REST Firebase. Seul le jeton de renouvellement chiffré est conservé sur le téléphone. */
final class FirebaseClient {
    private static final String API_KEY = "AIzaSyA1ZbLM6whPsKCzfnNzo8tVgEkTHHU-kSY";
    private static final String DATABASE = "https://perso-4fdd3-default-rtdb.europe-west1.firebasedatabase.app/";
    private static final String KEY_ALIAS = "adeux.firebase.session.v1";
    static final Object SESSION_LOCK = new Object();
    private static final ScheduledThreadPoolExecutor TIMEOUTS = new ScheduledThreadPoolExecutor(1, new ThreadFactory() {
        @Override public Thread newThread(Runnable task) {
            Thread thread = new Thread(task, "adeux-http-timeout");
            thread.setDaemon(true);
            return thread;
        }
    });
    static { TIMEOUTS.setRemoveOnCancelPolicy(true); }
    private static long generation;
    private static String cachedToken;
    private static long expiresAtMillis;

    private final SharedPreferences session;

    FirebaseClient(Context context) {
        session = context.getSharedPreferences("adeux.firebase.auth", Context.MODE_PRIVATE);
    }

    String uid() { return session.getString("uid", null); }
    String email() { return session.getString("email", null); }

    void signIn(String email, String password) throws IOException {
        if (email == null || email.trim().isEmpty() || password == null || password.isEmpty())
            throw new IOException("Saisis ton adresse e-mail et ton mot de passe.");
        long attempt;
        synchronized (SESSION_LOCK) { attempt = ++generation; }
        try {
            JSONObject body = new JSONObject().put("email", email.trim()).put("password", password)
                    .put("returnSecureToken", true);
            Reply reply = request("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + API_KEY,
                    "POST", body.toString(), false, false);
            if (!reply.ok()) {
                if (reply.code == 429 || reply.body.contains("TOO_MANY_ATTEMPTS"))
                    throw new IOException("Trop de tentatives de connexion. Réessaie plus tard.");
                throw new IOException("Connexion refusée. Vérifie ton adresse e-mail et ton mot de passe Firebase.");
            }
            JSONObject result = new JSONObject(reply.body);
            String uid = result.getString("localId");
            String accountEmail = result.getString("email");
            String refreshToken = result.getString("refreshToken");
            String idToken = result.getString("idToken");
            long expiresIn = result.getLong("expiresIn");
            synchronized (SESSION_LOCK) {
                if (generation != attempt) throw new IOException("Une autre connexion a remplacé cette demande.");
                if (!session.edit().putString("uid", uid).putString("email", accountEmail)
                        .putString("grant", encrypt(refreshToken)).commit())
                    throw new IOException("Le téléphone ne peut pas conserver la connexion.");
                cache(idToken, expiresIn);
            }
        } catch (JSONException e) {
            throw new IOException("Réponse de connexion Firebase incomplète.", e);
        }
    }

    void signOut() throws IOException {
        synchronized (SESSION_LOCK) {
            generation++;
            cachedToken = null;
            if (!session.edit().clear().commit()) throw new IOException("Impossible de fermer la session sur ce téléphone.");
        }
    }

    void requireUser(String expectedUid) throws IOException {
        if (expectedUid == null || expectedUid.isEmpty() || !expectedUid.equals(uid()))
            throw new IOException("Ouvre À deux et connecte le compte qui a préparé cette saisie.");
    }

    String token(String expectedUid) throws IOException {
        final long current;
        final String refresh;
        synchronized (SESSION_LOCK) {
            requireUser(expectedUid);
            if (cachedToken != null && System.currentTimeMillis() < expiresAtMillis) return cachedToken;
            current = generation;
            refresh = decrypt(session.getString("grant", ""));
        }
        try {
            String body = "grant_type=refresh_token&refresh_token=" + encode(refresh);
            Reply reply = request("https://securetoken.googleapis.com/v1/token?key=" + API_KEY, "POST", body, true, false);
            if (!reply.ok()) throw new IOException(reply.code >= 500 || reply.code == 429
                    ? "Firebase est momentanément indisponible. Réessaie dans un instant."
                    : "La connexion Firebase a expiré. Reconnecte ton compte dans À deux.");
            JSONObject result = new JSONObject(reply.body);
            String idToken = result.getString("id_token");
            long expiresIn = result.getLong("expires_in");
            synchronized (SESSION_LOCK) {
                requireUser(expectedUid);
                if (generation != current || !expectedUid.equals(result.getString("user_id")))
                    throw new IOException("Le compte Firebase a changé. Vérifie ta session.");
                String rotated = result.getString("refresh_token");
                if (!rotated.equals(refresh) && !session.edit().putString("grant", encrypt(rotated)).commit())
                    throw new IOException("Impossible de renouveler la connexion sur ce téléphone.");
                cache(idToken, expiresIn);
                return idToken;
            }
        } catch (JSONException e) {
            throw new IOException("Réponse de renouvellement Firebase incomplète.", e);
        }
    }

    private static void cache(String token, long seconds) {
        cachedToken = token;
        expiresAtMillis = System.currentTimeMillis() + Math.max(0, seconds - 90) * 1000;
    }

    Reply database(String path, String token, String method, JSONObject body, boolean createOnly) throws IOException {
        // Les ID tokens Firebase RTDB sont transmis au moyen du paramètre auth officiel.
        // L'URL et le corps REST ne doivent jamais être journalisés ou présentés à l'écran.
        String url = DATABASE + path + ".json?auth=" + encode(token);
        if ("GET".equals(method)) url += "&shallow=true";
        // Firebase rejects print=silent when If-Match is present (HTTP 400).
        else if (!createOnly) url += "&print=silent";
        Reply reply = request(url, method, body == null ? null : body.toString(), false, createOnly);
        if (reply.code == 401) synchronized (SESSION_LOCK) { cachedToken = null; }
        return reply;
    }

    private static String encode(String text) throws IOException { return URLEncoder.encode(text, "UTF-8"); }

    static final class Reply {
        final int code;
        final String body;
        Reply(int code, String body) { this.code = code; this.body = body; }
        boolean ok() { return code >= 200 && code < 300; }
    }

    static final class NotSent extends IOException {
        NotSent() { super("Connexion impossible. Aucune saisie transmise, tu peux réessayer."); }
    }

    private static Reply request(String url, String method, String body, boolean form, boolean createOnly) throws IOException {
        HttpsURLConnection connection = null;
        ScheduledFuture<?> deadline = null;
        boolean startedBody = false;
        try {
            connection = (HttpsURLConnection) new URL(url).openConnection();
            final HttpsURLConnection active = connection;
            deadline = TIMEOUTS.schedule(new Runnable() {
                @Override public void run() { active.disconnect(); }
            }, 15, TimeUnit.SECONDS);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(7000);
            // Tunnel officiel RTDB pour les clients HTTP sans méthode PATCH native.
            if ("PATCH".equals(method)) {
                connection.setRequestMethod("POST");
                connection.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            } else {
                connection.setRequestMethod(method);
            }
            if (createOnly) connection.setRequestProperty("If-Match", "null_etag");
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(bytes.length);
                connection.setRequestProperty("Content-Type", form ? "application/x-www-form-urlencoded" : "application/json");
                try (OutputStream out = connection.getOutputStream()) {
                    startedBody = true;
                    out.write(bytes);
                }
            }
            int code = connection.getResponseCode();
            InputStream stream = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
            if (stream == null) return new Reply(code, "");
            try (InputStream input = stream; ByteArrayOutputStream data = new ByteArrayOutputStream()) {
                byte[] chunk = new byte[2048];
                int count;
                while ((count = input.read(chunk)) != -1) {
                    if (data.size() + count > 32768) throw new IOException();
                    data.write(chunk, 0, count);
                }
                return new Reply(code, new String(data.toByteArray(), StandardCharsets.UTF_8));
            }
        } catch (IOException e) {
            // Le message du transport peut contenir l'URL privée.
            if (body != null && !startedBody) throw new NotSent();
            throw new IOException("Firebase est injoignable. Vérifie la connexion Internet.");
        } finally {
            if (deadline != null) deadline.cancel(false);
            if (connection != null) connection.disconnect();
        }
    }

    private static SecretKey key() throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(KEY_ALIAS, null);
        if (existing != null) return existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    private static String encrypt(String value) throws IOException {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "."
                    + Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        } catch (GeneralSecurityException e) {
            throw new IOException("Le téléphone n’a pas pu protéger la connexion Firebase.", e);
        }
    }

    private static String decrypt(String encrypted) throws IOException {
        try {
            String[] parts = encrypted.split("\\.", -1);
            if (parts.length != 2) throw new GeneralSecurityException();
            byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IOException("La session de ce téléphone a expiré. Reconnecte ton compte dans À deux.", e);
        }
    }
}
