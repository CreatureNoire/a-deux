package fr.creaturenoire.adeux;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** Comptes partagés du site À deux. Appeler les opérations réseau sur un thread d'arrière-plan. */
public final class AccountsStore {
    private static final Object WRITE_LOCK = new Object();
    private final FirebaseClient client;
    private final SharedPreferences journal;

    public AccountsStore(Context context) {
        Context app = context.getApplicationContext();
        client = new FirebaseClient(app);
        journal = app.getSharedPreferences("adeux.firebase.widget.operations", Context.MODE_PRIVATE);
    }

    public String getEmail() { return client.email(); }
    public String getUid() { return client.uid(); }
    public void signIn(String email, String password) throws IOException { client.signIn(email, password); }
    public void signOut() throws IOException { client.signOut(); }

    /**
     * L'UUID, le compte, le montant et la date sont ceux de la validation initiale du widget.
     * Une reprise ne doit jamais recréer une dépense modifiée ou supprimée depuis le site.
     */
    public void save(String expectedUid, String operationId, String target, String payer, long cents,
                     String label, String comment, long timestampMillis, String month) throws IOException {
        boolean invoice = "facture".equals(target);
        if (!invoice && !"budget".equals(target)) throw new IOException("Sélectionne Facture ou Budget.");
        if (!"Jason".equals(payer) && !"Aurore".equals(payer)) throw new IOException("Choisis la personne qui a payé.");
        if (cents <= 0 || cents > 10000000000L) throw new IOException("Indique un montant positif valide.");
        if (month == null || !month.matches("[0-9]{4}-(0[1-9]|1[0-2])") || timestampMillis <= 0)
            throw new IOException("Date de dépense invalide.");
        if (!validId(operationId)) throw new IOException("La saisie du widget a expiré. Recommence la saisie.");
        String text = label == null ? "" : label.trim();
        if (text.isEmpty()) text = invoice ? "Facture maison" : "Dépense du budget";
        if (text.length() > 80) throw new IOException("Le libellé doit tenir en 80 caractères.");
        final String note;
        try {
            note = WidgetReason.comment(comment);
        } catch (IllegalArgumentException invalid) {
            throw new IOException(invalid.getMessage(), invalid);
        }

        String id = "b_" + operationId;
        String primary = (invoice ? "factures/" : "depenses/") + id;
        String prefix = "budgetMensuel/months/" + month;
        List<String> paths = new ArrayList<>();
        paths.add(primary);
        JSONObject request;
        try {
            JSONObject record = new JSONObject().put("description", text).put("payeur", payer)
                    .put("montant", cents / 100.0).put("date", timestampMillis).put("paye", false);
            if (!note.isEmpty()) record.put("commentaire", note);
            if (invoice) {
                request = record.put("remboursement", false);
            } else {
                String line = prefix + "/lines/" + id;
                String link = prefix + "/links/depenses~" + id;
                paths.add(line);
                paths.add(link);
                JSONObject budgetLine = new JSONObject().put("label", text).put("kind", "expense")
                        .put("amount", cents).put("frequency", "once").put("active", true);
                request = new JSONObject().put(primary, record).put(line, budgetLine).put(link, id);
            }
        } catch (JSONException e) {
            throw new IOException("La saisie du widget est invalide.", e);
        }
        String fingerprint = digest(new JSONArray(WidgetReason.identityFields(
                target, payer, cents, text, timestampMillis, month, note)).toString());
        String key = expectedUid + ":" + operationId;

        synchronized (WRITE_LOCK) {
            client.requireUser(expectedUid);
            String state = journal.getString(key, null);
            if (("done:" + fingerprint).equals(state)) return;
            if (state != null && !state.equals("sent:" + fingerprint))
                throw new IOException("Cette demande a déjà servi pour une autre saisie.");
            String token = client.token(expectedUid);
            // PATCH multi-chemins ne supporte pas If-Match. Le premier envoi utilise des clés UUID
            // fraîches, puis le journal interdit tout second PATCH après un résultat incertain.
            if (state != null || !invoice) {
                int found = 0;
                for (String path : paths) {
                    client.requireUser(expectedUid);
                    FirebaseClient.Reply read = client.database(path, token, "GET", null, false);
                    if (!read.ok()) throw firebaseError(read.code);
                    if (!"null".equals(read.body.trim())) found++;
                }
                if (state != null && found == paths.size()) {
                    recordState(key, "done:" + fingerprint);
                    return;
                }
                if (state != null)
                    throw new IOException("Envoi non confirmé. Vérifie la saisie dans À deux avant d’en créer une autre.");
                if (found != 0)
                    throw new IOException("Cette saisie existe déjà dans Firebase. Aucune valeur n’a été remplacée.");
            }

            // Une déconnexion ou un changement de compte ne peut pas s'intercaler dans cet envoi.
            synchronized (FirebaseClient.SESSION_LOCK) {
                client.requireUser(expectedUid);
                recordState(key, "sent:" + fingerprint);
                FirebaseClient.Reply reply;
                try {
                    reply = client.database(invoice ? primary : "", token, invoice ? "PUT" : "PATCH", request, invoice);
                } catch (FirebaseClient.NotSent e) {
                    recordState(key, null);
                    throw e;
                } catch (IOException e) {
                    throw new IOException("Réponse Firebase interrompue. Réessaie pour vérifier le même envoi.", e);
                }
                if (!reply.ok()) {
                    // Seuls les rejets définitifs permettent un nouvel essai. Un 5xx pourrait provenir
                    // d'un intermédiaire après l'écriture : conserver le marqueur de vérification.
                    if (reply.code == 400 || reply.code == 401 || reply.code == 403 || reply.code == 404 || reply.code == 429)
                        recordState(key, null);
                    if (reply.code == 412) {
                        recordState(key, "conflict:" + fingerprint);
                        throw new IOException("Cette facture existe déjà dans Firebase. Aucune valeur n’a été remplacée.");
                    }
                    throw firebaseError(reply.code);
                }
                recordState(key, "done:" + fingerprint);
            }
        }
    }

    private void recordState(String key, String value) throws IOException {
        SharedPreferences.Editor edit = journal.edit();
        if (value == null) edit.remove(key);
        else edit.putString(key, value);
        if (!edit.commit()) throw new IOException("Impossible de conserver le suivi de cet envoi sur le téléphone.");
    }

    private static boolean validId(String value) {
        if (value == null || value.length() != 36) return false;
        try {
            UUID uuid = UUID.fromString(value);
            return uuid.version() == 4 && uuid.variant() == 2 && uuid.toString().equals(value);
        } catch (IllegalArgumentException ex) { return false; }
    }

    private static String digest(String value) throws IOException {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder output = new StringBuilder(64);
            for (byte b : bytes) output.append(Character.forDigit((b >>> 4) & 15, 16))
                    .append(Character.forDigit(b & 15, 16));
            return output.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IOException("Impossible de vérifier l’identité de cette saisie.", e);
        }
    }

    private static IOException firebaseError(int code) {
        if (code == 401 || code == 403)
            return new IOException("Firebase refuse l’accès. Vérifie le compte connecté et ses autorisations.");
        if (code == 400 || code == 404)
            return new IOException("Firebase ne reconnaît pas cette saisie ou cette base de données.");
        return new IOException("Firebase est momentanément indisponible. Réessaie avec la même saisie.");
    }
}
