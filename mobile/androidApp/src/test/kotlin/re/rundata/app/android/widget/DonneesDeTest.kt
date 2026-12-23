package re.rundata.app.android.widget

import re.rundata.app.AvisEau
import re.rundata.app.Commune
import re.rundata.app.Journee
import re.rundata.app.Mesure
import re.rundata.app.Vigilance
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * Ce que le widget garde d'une journée lue (Donnees.de) : ce qui n'a pas été lu reste « non lu » (null), jamais une
 * liste vide qui dirait « rien aujourd'hui » ou « pas d'alerte » ; une lecture réussie efface l'échec précédent.
 */
class DonneesDeTest {
    private val saintPierre = Commune("saint-pierre", "Saint-Pierre")
    private val journee = Journee(
        commune = saintPierre,
        resume = null,
        mesure = Mesure("26 °C", "Saint-Pierre Pierrefonds (aéroport)", 3.2, "23/12 07:30"),
        vigilance = Vigilance(
            texte = "Vigilance jaune fortes pluies / orages", etat = "jaune fortes pluies / orages", zone = "Sud", pastilles = emptyList(),
            auDessusDuVert = true, alerteCyclonique = null, emise = "23/12 06:00",
            officiel = "Consulter le site officiel de Météo-France : https://vigilance.meteofrance.fr/fr/la-reunion ",
        ),
        volcan = null,
        coupures = emptyList(),
        citer = null,
        sources = emptyList(),
        lueA = "23/12 07:41",
    )

    @Test
    fun desAgendasDesMediasEtDesAlertesNonLusRestentNonLus() {
        val d = Donnees.de(journee)
        assertNull(d.sorties, "agendas non lus : pas « aucune sortie »")
        assertNull(d.routes, "médias non lus : pas « rien sur les routes »")
        assertNull(d.alertes, "alertes non lues : jamais « pas d'alerte »")
        assertNull(d.alertesEmise)
        assertEquals(false, d.vigilanceLue)
        assertEquals(false, d.cyclonesLus)
        assertNull(d.mer)
        assertNull(d.prevision)
    }

    @Test
    fun laMesureGardeSonHeureEtSaStationEtLaLectureEffaceLEchec() {
        val d = Donnees.de(journee)
        assertEquals("26 °C", d.temperature)
        assertEquals("23/12 07:30", d.heure)
        assertEquals("Saint-Pierre Pierrefonds (aéroport)", d.station)
        assertEquals("23/12 07:41", d.lueA)
        assertNull(d.echecA)
        assertEquals(Donnees.FORMAT, d.format)
        // Le widget relit ce qu'il a gardé tel quel.
        assertEquals(d, Donnees.decoder(Donnees.encoder(d)))
    }

    @Test
    fun laVigilanceGardeSaZoneEtLeSeulLienOfficiel() {
        val d = Donnees.de(journee)
        assertEquals("jaune fortes pluies / orages", d.etat)
        assertEquals("Sud", d.zone)
        assertEquals(true, d.vigilanceEnPremier)
        assertEquals("https://vigilance.meteofrance.fr/fr/la-reunion", d.officielLien)
        // Un champ officiel sans lien n'invente pas d'adresse.
        assertNull(Donnees.de(journee.copy(vigilance = journee.vigilance!!.copy(officiel = "Consulter le site de Météo-France"))).officielLien)
        // Pas de vigilance lue : rien n'est dit de la zone.
        val sans = Donnees.de(journee.copy(vigilance = null))
        assertNull(sans.etat)
        assertNull(sans.zone)
        assertEquals(false, sans.vigilanceEnPremier)
    }

    @Test
    fun lAvisDEauEnPremierEtLeNombreDesAutres() {
        val boire = AvisEau("Eau non potable", nePasBoire = true, lien = "https://example.org/avis", secteurs = listOf("TRAITEMENT ST FRANCOIS"))
        val coupure = AvisEau("Coupure", nePasBoire = false, lien = null, de = "lundi 28/12 à 21:00", etat = "à venir")
        val d = Donnees.de(journee.copy(coupures = listOf(coupure, boire)))
        assertEquals("Eau à ne pas boire, secteur Traitement St Francois.", d.eau)
        assertEquals("https://example.org/avis", d.eauLien)
        assertEquals(1, d.eauAutres)
        val rien = Donnees.de(journee)
        assertNull(rien.eau)
        assertEquals(0, rien.eauAutres)
    }
}
