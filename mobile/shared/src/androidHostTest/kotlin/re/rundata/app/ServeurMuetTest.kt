package re.rundata.app

import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/**
 * Quand rundata.re ne répond pas, répond une erreur ou une réponse qu'on ne sait pas lire : l'appli le dit, avec la
 * raison, et garde la dernière journée lue ; elle ne montre jamais une réponse à moitié lue comme une journée.
 */
class ServeurMuetTest {
    private val resume = requireNotNull(javaClass.getResource("/mcp/resume-saint-pierre-2.json")).readText()
    private val saintPierre = COMMUNES.first { it.slug == "saint-pierre" }

    private fun erreur(texte: String, flux: Boolean = false) = assertFailsWith<McpErreur> { lireReponse(texte, flux) }.message

    @Test
    fun uneReponseQuOnNeSaitPasLireEstUneErreurDite() {
        assertEquals("réponse illisible", erreur("<html>502 Bad Gateway</html>"))
        assertEquals("réponse sans résultat", erreur("""{"jsonrpc":"2.0","id":1}"""))
        assertEquals("réponse sans texte", erreur("""{"jsonrpc":"2.0","id":1,"result":{"content":[]}}"""))
        assertEquals("texte illisible", erreur("""{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"pas du json"}]}}"""))
        assertEquals("réponse vide", erreur(": ping\n\n", flux = true))
        // L'erreur JSON-RPC du serveur, et celle de l'outil, dites telles quelles.
        assertEquals("Invalid params", erreur("""{"jsonrpc":"2.0","id":1,"error":{"code":-32602,"message":"Invalid params"}}"""))
        assertEquals("erreur du serveur", erreur("""{"jsonrpc":"2.0","id":1,"error":{"code":-32603}}"""))
        val outil = """{"erreur":"Lieu introuvable à La Réunion : « Zorglubville »."}"""
        assertEquals("Lieu introuvable à La Réunion : « Zorglubville ».", erreur(reponse(outil, isError = true)))
        assertEquals("erreur de l'outil", erreur(reponse("{}", isError = true)))
    }

    @Test
    fun leDernierEvenementDuFluxEstLaReponse() {
        val texte = "event: message\ndata: ${reponse("""{"resume":"premier"}""")}\n\nevent: message\ndata: ${reponse("""{"resume":"dernier"}""")}\n\n"
        assertEquals("dernier", lireReponse(texte, flux = true)["resume"]?.jsonPrimitive?.content)
    }

    @Test
    fun unServeurEnErreurOuInjoignableEstDitAvecSaRaison() = runTest {
        val enPanne = RundataMcp(HttpClient(MockEngine { respond("", HttpStatusCode.BadGateway) }), "rundata.re-android/test")
        assertEquals("rundata.re a répondu 502", assertFailsWith<McpErreur> { enPanne.appeler("resume_du_jour") }.message)
        val injoignable = RundataMcp(HttpClient(MockEngine { throw java.io.IOException("pas de route") }), "rundata.re-android/test")
        assertEquals("rundata.re ne répond pas", assertFailsWith<McpErreur> { injoignable.appeler("resume_du_jour") }.message)
    }

    /** Les réglages d'un téléphone qui a déjà lu la journée de Saint-Pierre. */
    private class Telephone(gardee: Journee) : Reglages {
        override var commune: String? = "saint-pierre"
        val journees = mutableMapOf("saint-pierre" to Gardee.enJson(gardee))
        override fun journeeGardee(slug: String) = journees[slug]
        override fun garderJournee(slug: String, json: String) { journees[slug] = json }
    }

    @Test
    fun uneErreurDeLOutilGardeLaJourneePrecedenteEtSonHeure() = runTest {
        val lue = journeeDe(saintPierre, lireReponse(resume, flux = false), null)
        val telephone = Telephone(lue)
        val enErreur = RundataMcp(HttpClient(MockEngine {
            respond(reponse("""{"erreur":"Le résumé ne répond pas pour le moment."}""", isError = true), HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        }), "rundata.re-android/test")
        val modele = Modele(JourneeSource(enErreur), telephone, backgroundScope, horloge = { "23/12 09:12" })
        val e = modele.etat.first { it is Etat.Erreur } as Etat.Erreur
        assertEquals("Le résumé ne répond pas pour le moment.", e.message)
        assertEquals(lue, e.precedente)
        assertEquals(lue.lueA, e.precedente?.lueA)
        assertEquals("23/12 09:12", e.a)
        // La journée gardée n'est pas remplacée par l'échec.
        assertEquals(lue, Gardee.de(telephone.journees["saint-pierre"]))
    }

    @Test
    fun sansReseauLEchecLeDitSansAccuserRundata() = runTest {
        val lue = journeeDe(saintPierre, lireReponse(resume, flux = false), null)
        val horsReseau = RundataMcp(HttpClient(MockEngine { throw java.io.IOException("réseau absent") }), "rundata.re-android/test")
        val modele = Modele(JourneeSource(horsReseau), Telephone(lue), backgroundScope, horloge = { "23/12 09:12" }, reseau = { false })
        val e = modele.etat.first { it is Etat.Erreur } as Etat.Erreur
        assertEquals(Modele.SANS_RESEAU, e.message)
        assertEquals(lue, e.precedente)
    }

    @Test
    fun leVolcanDuResumeEstLuTelQuel() {
        val j = journeeDe(saintPierre, avecVolcan(buildJsonObject {
            put("niveau_orsec", "Alerte 1")
            put("eruption_en_cours", "oui, d'après l'OVPF")
            put("alerte", true)
            put("page", "https://rundata.re/volcan")
        }), null)
        assertEquals(Volcan("Alerte 1", "oui, d'après l'OVPF", true, "https://rundata.re/volcan"), j.volcan)
        // Sans éruption ni alerte : rien n'est déduit, et la page reste celle du site.
        val calme = journeeDe(saintPierre, avecVolcan(buildJsonObject { put("niveau_orsec", "Vigilance volcanique") }), null).volcan
        assertNotNull(calme)
        assertNull(calme.eruption)
        assertEquals(false, calme.alerte)
        assertEquals("$SITE/volcan", calme.page)
        // Hors des communes du volcan, le résumé n'a pas de bloc : pas de volcan.
        assertNull(journeeDe(saintPierre, lireReponse(resume, flux = false), null).volcan)
    }

    @Test
    fun leMoisDUneHeureDeLectureAbsenteEstInconnu() {
        assertEquals(12, moisDe("23/12 07:41"))
        assertEquals(0, moisDe(null))
        assertEquals(0, moisDe("07:41"))
    }

    private fun avecVolcan(v: JsonObject): JsonObject = JsonObject(lireReponse(resume, flux = false) + ("volcan" to v))

    private fun reponse(texte: String, isError: Boolean = false): String = buildJsonObject {
        put("jsonrpc", "2.0")
        put("id", 1)
        put("result", buildJsonObject {
            put("content", Json.parseToJsonElement("""[{"type":"text","text":${JsonPrimitive(texte)}}]""").jsonArray)
            if (isError) put("isError", true)
        })
    }.toString()
}
