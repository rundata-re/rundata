package re.rundata.app.android.widget

import re.rundata.app.Alerte
import re.rundata.app.Pastille
import re.rundata.app.Quand
import re.rundata.app.pastillesDe

/** Les lignes du widget « La journée », de haut en bas. */
data class Lignes(
    val titre: String,
    val grande: String?,
    val detail: String?,
    /** Une pastille par phénomène que la phrase de la zone nomme, chacune dans sa couleur ; aucune sans vigilance émise. */
    val vigilance: List<Pastille>,
    /** « zone Nord » sous les pastilles ; « Pas de vigilance émise · zone Nord » quand rien n'est émis. */
    val zone: String?,
    val alerte: String?,
    val eau: String? = null,
    /** « Lu le 21/11 à 20:11 » : en haut, le jour et l'heure (de La Réunion) de la dernière lecture réussie. */
    val lue: String? = null,
    /** La mention du kit, mot pour mot, sous la vigilance : OFFICIEL. */
    val officiel: String? = null,
    /** « Prévision : … » : une PRÉVISION, jamais dite comme une alerte. */
    val prevision: String? = null,
)

/** La mention de Météo-France, une phrase entière avec ces mots exacts (le kit) : jamais une forme courte. */
const val OFFICIEL = "Consulter le site officiel de Météo-France"
/** Là où elle mène quand le résumé ne donne pas le lien (src/providers/vigilance.ts OFFICIEL_VIGILANCE). */
const val OFFICIEL_VIGILANCE = "https://vigilance.meteofrance.fr/fr/la-reunion"

const val CHOISIR = "Toucher pour choisir une commune."
const val LECTURE = "Lecture des données…"

/**
 * Si la dernière lecture réussie est d'un autre jour qu'`aujourdhui` (« 01/01 », heure de La Réunion) : après minuit,
 * tant qu'aucune lecture ne passe, les sorties et la prévision gardées sont celles de la veille, jamais « du jour ».
 * Sans `aujourdhui` ou sans jour lu, on ne sait pas : rien n'est retiré.
 */
fun lueUnAutreJour(d: Donnees, aujourdhui: String?): Boolean {
    fun jourMois(j: String?) = j?.split("/")?.mapNotNull { it.trim().toIntOrNull() }?.takeIf { it.size == 2 }
    val lu = jourMois(Quand.jour(d.lueA)) ?: return false
    val ici = jourMois(aujourdhui) ?: return false
    return lu != ici
}

/** Les mots du widget, d'après `d` ; `commune` : celle du widget, null quand aucune n'est choisie ; `aujourdhui` : « 01/01 ». */
fun lignes(d: Donnees?, commune: String?, aujourdhui: String? = null): Lignes {
    if (d == null || commune == null || d.commune != commune) {
        return Lignes(commune ?: "rundata.re", null, if (commune == null) CHOISIR else LECTURE, emptyList(), null, null)
    }
    // Les mots de la zone tels que le résumé les écrit, chacun dans la couleur qu'il nomme.
    val vigilance = pastillesDe(d.etat)
    val detail = when {
        d.temperature == null -> "Pas de mesure récente."
        else -> "mesurée" + (d.heure?.let { " " + Quand.a(it, d.lueA) } ?: "") + (d.station?.let { ", $it" } ?: "")
    }
    val zone = when {
        d.etat == null -> null
        vigilance.isNotEmpty() -> d.zone?.let { "zone $it" }
        else -> d.etat.replaceFirstChar(Char::uppercaseChar) + (d.zone?.let { " · zone $it" } ?: "")
    }
    return Lignes(d.commune, d.temperature, detail, vigilance, zone, horsLigne(d), d.eau, d.lueA?.let(Quand::lu), OFFICIEL.takeIf { d.etat != null }, d.prevision.takeUnless { lueUnAutreJour(d, aujourdhui) })
}

/** « rundata.re injoignable le 22/11 à 20:05 : mesure de 19:30. » ; null quand la dernière lecture a réussi. */
fun horsLigne(d: Donnees): String? = d.echecA?.let {
    when {
        d.temperature != null && d.heure != null -> "rundata.re injoignable ${Quand.a(it)} : mesure ${Quand.du(d.heure, it)}."
        d.lueA != null -> "rundata.re injoignable ${Quand.a(it)} : lu ${Quand.a(d.lueA, it)}."
        else -> "rundata.re injoignable ${Quand.a(it)}."
    }
}

/** La vigilance en un mot ou deux, pour le bandeau : « Vigilance verte », « Pas de vigilance émise ». */
fun vigilanceCourte(d: Donnees): Pair<String, Pastille?>? {
    val p = pastillesDe(d.etat)
    return when {
        d.etat == null -> null
        p.isEmpty() -> d.etat.replaceFirstChar(Char::uppercaseChar) to null
        else -> p.first().texte to p.first()
    }
}

/** Les sections du grand widget « Aujourd'hui » : un titre, des lignes, et ce qui se dit quand il n'y a rien. */
data class Section(val titre: String, val lignes: List<Ligne>, val vide: String?, val enPlus: Int = 0)

/** « Sortir », « Routes », « Eau », avec `n` lignes au plus chacune ; `aujourdhui` : « 01/01 », heure de La Réunion. */
fun sections(d: Donnees, n: Int, aujourdhui: String? = null): List<Section> {
    // Les sorties gardées d'une lecture de la veille ne sont pas celles du jour : leur heure seule les dirait d'aujourd'hui.
    val veille = lueUnAutreJour(d, aujourdhui)
    val sorties = if (veille) Section("Sortir", emptyList(), "Sorties du jour pas encore lues (dernière lecture le ${Quand.jour(d.lueA)}).") else d.sorties?.let { s ->
        Section("Sortir", s.take(n), "Aucun événement trouvé aujourd'hui dans les agendas lus par rundata.re.", (s.size - n).coerceAtLeast(0))
    } ?: Section("Sortir", emptyList(), "Agendas non lus pour l'instant.")
    val toutes = d.routes.orEmpty() + d.bus
    val routes = Section(
        "Routes et bus", toutes.take(n),
        if (d.routes == null) "Informations des médias non lues pour l'instant." else "Aucune information des médias sur les routes ces dernières heures.",
        (toutes.size - n).coerceAtLeast(0),
    )
    val eau = Section(
        "Eau", listOfNotNull(d.eau?.let { Ligne(it) }),
        "Pas d'avis de coupure récent ou à venir" + (d.distributeur?.let { ", d'après $it." } ?: "."),
        d.eauAutres,
    )
    return listOf(sorties, routes, eau)
}

/** « et 2 autres » sous une section coupée. */
fun enPlus(n: Int): String? = if (n <= 0) null else "et $n autre${if (n > 1) "s" else ""} sur rundata.re"

/** Le bandeau d'alerte : ce qu'elle dit, puis son heure (« bulletin du 22/11 à 16:21 », « avis du CMRS du 23/11 10:00 »). */
data class LigneAlerte(val texte: String, val heure: String?, val detail: String?, val alerte: Alerte?)

/** La vigilance pas lue : jamais « pas d'alerte ». La forme longue là où il y a la place. */
const val ALERTES_NON_LUES = "Vigilance pas encore lue"
const val ALERTES_NON_LUES_LONG = "Vigilance pas encore lue, réessai bientôt"
const val PAS_D_ALERTE = "Pas d'alerte en cours"

/** « bulletin du 22/11 à 16:21 », « avis du CMRS du 23/11 10:00 » : toujours avec le jour. */
fun heureAlerte(a: Alerte): String? = a.heure?.let { if (a.systeme) "avis du CMRS du $it" else "bulletin ${Quand.du(it)}" }

/**
 * Le widget « Alerte » : la plus grave, sa couleur et son heure ; « Pas d'alerte en cours », avec la zone et l'heure
 * du bulletin, seulement quand la vigilance a été lue ; « Vigilance pas encore lue » sinon, jamais un « rien » inventé.
 */
fun ligneAlerte(d: Donnees): LigneAlerte {
    val a = d.alertes?.firstOrNull()
    return when {
        a != null -> LigneAlerte(a.texte, heureAlerte(a), a.detail, a)
        d.alertes == null || !d.vigilanceLue -> LigneAlerte(ALERTES_NON_LUES, null, null, null)
        else -> LigneAlerte(PAS_D_ALERTE, d.alertesEmise?.let { "bulletin ${Quand.du(it)}" }, listOfNotNull(d.zone?.let { "zone $it" }, "d'après Météo-France").joinToString(" · "), null)
    }
}

/** « et 1 autre alerte » sous la plus grave. */
fun enPlusAlertes(n: Int): String? = if (n <= 0) null else "et $n autre${if (n > 1) "s" else ""} alerte${if (n > 1) "s" else ""}"

/** Sous la température de la mer : « mer, bouée à 22:50 » quand une bouée mesure près de la commune (sans son nom, qui
 * ne tenait pas : « Saint-Pierre (large) ») ;
 * sinon « mer, vue par satellite le 21/11 », le jour du passage ; sans lui, « mer, vue par satellite ». */
fun libelleMer(jour: String?, bouee: String? = null, heure: String? = null): String = when {
    // « à » et l'heure restent ensemble (espace insécable) : à 200 %, l'heure passe à la ligne avec « à », jamais coupée.
    bouee != null -> "mer, bouée" + (heure?.let { " à\u00a0$it" } ?: "")
    jour != null -> "mer, vue par satellite le $jour"
    else -> "mer, vue par satellite"
}

/** Jusqu'où les grands nombres d'un widget suivent la taille du texte d'Android. */
const val PLAFOND_CHIFFRES = 1.3f

/**
 * La taille à donner à un grand nombre (température, mer) de `sp` à l'échelle de texte `echelle` d'Android : il grossit
 * avec elle jusqu'à PLAFOND_CHIFFRES, pas au-delà, pour rester entier dans sa colonne (à 200 %, « 25,1 °C » devenait
 * « 25,… » dans le 4×1, 24/11/2026). Les petits textes suivent le réglage, sur plus de lignes.
 */
fun tailleChiffre(sp: Float, echelle: Float): Float = if (echelle > PLAFOND_CHIFFRES) sp * PLAFOND_CHIFFRES / echelle else sp
