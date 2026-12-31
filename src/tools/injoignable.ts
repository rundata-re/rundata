/**
 * A site that did not answer at the last read, in the validated words: it is neither gone
 * nor empty. With what was read before kept, the hour of that read; without, that the read failed. Never « fermé »,
 * « vide », « ne publie pas », and never why it is silent: we do not know.
 *
 * The subject is always the site, as the source shows its name (« le site de la mairie de Sainte-Marie », « le site de
 * la CIREST »), never the institution alone, which would read as ignoring a request.
 */

/**
 * « 24/10 10:00 » → « le 24/10 à 10:00 », with its day even today: « aujourd'hui » misleads on a page copied or read
 * the next day (as lu_le).
 */
export function when(at: string, _now?: Date): string {
  const [day, hour] = at.split(" ");
  return `le ${day} à ${hour}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface Injoignable {
  /** The whole of it, for a field (`injoignable`) or under a list on a page. */
  texte: string;
  /** In a few words, for a summary or a tile's detail. */
  court: string;
}

/**
 * `site`: « le site de la CIREST ». `keptAt`: when what is still shown was read (« 24/10 10:00 »), undefined when
 * nothing is kept. `readAt`: the read that failed. `mayChange`: what is shown may have changed since (notices, an
 * agenda): the reader is sent to the site. `illisible`: the site answered, and our read of what it publishes failed
 * (cache.ts `illisible`): never said as a site that does not answer (01/12/2026).
 */
export function injoignable(site: string, keptAt: string | undefined, readAt: string, now: Date, mayChange = true, illisible = false): Injoignable {
  if (illisible) {
    if (keptAt) {
      const at = when(keptAt, now);
      return { texte: `Lu ${at}\u00a0: depuis, ${site} répond, mais rundata.re n'arrive pas à lire ce qu'il publie.${mayChange ? " Ce qui suit peut avoir changé\u00a0: voir son site." : ""}`, court: `lu ${at}, rundata.re n'arrive plus à le lire` };
    }
    const hour = when(readAt, now);
    return {
      texte: `${capital(site)} répond, mais rundata.re n'a pas pu lire ce qu'il publie à sa dernière lecture (${hour})\u00a0: on ne sait donc pas ici ce qu'il annonce en ce moment.`,
      court: `rundata.re n'a pas pu lire ce site à sa dernière lecture (${hour})`,
    };
  }
  if (keptAt) {
    const at = when(keptAt, now);
    return { texte: `Lu ${at} : ${site} n'a pas répondu depuis.${mayChange ? " Ce qui suit peut avoir changé : voir son site." : ""}`, court: `lu ${at}, sans réponse depuis` };
  }
  const hour = when(readAt, now);
  return {
    texte: `${capital(site)} n'a pas répondu à la dernière lecture (${hour}) : rundata.re ne sait pas ce qu'il annonce en ce moment.`,
    court: `site sans réponse à la dernière lecture de rundata.re (${hour})`,
  };
}

/**
 * Media not read this time, in one sentence (the page of the news, the tool's summary). `readAt`: the read that failed.
 * `illisibles`: those of `names` whose site answered and whose read failed (cache.ts `illisible`): never said as a site
 * that did not answer (01/12/2026). `lues`: when the news shown were read, when none of the media was since. With a date, « n'a pas pu le lire à la dernière lecture », as in #1622.
 */
export function mediasNonLus(names: string[], readAt: string, now: Date, illisibles: string[] = [], lues?: string): string {
  const at = when(readAt, now);
  const gardees = lues ? ` Les titres des médias datent de la dernière lecture réussie, ${when(lues, now)}.` : "";
  const unread = names.filter((n) => illisibles.includes(n));
  const silent = names.filter((n) => !illisibles.includes(n));
  const head = `Non lus cette fois\u00a0: ${names.join(", ")}.`;
  if (!unread.length || !silent.length) {
    const many = names.length > 1;
    const what = !unread.length
      ? `${many ? "Leurs sites n'ont pas répondu" : "Son site n'a pas répondu"}`
      : `${many ? "Leurs sites répondent, mais rundata.re n'a pas pu les lire" : "Son site répond, mais rundata.re n'a pas pu le lire"}`;
    return `${head} ${what} à la dernière lecture (${at})\u00a0: rundata.re ne sait pas ce qu'${many ? "ils annoncent" : "il annonce"} en ce moment.${gardees}`;
  }
  const read = unread.length > 1 ? "répondent, mais rundata.re n'a pas pu les lire" : "répond, mais rundata.re n'a pas pu le lire";
  return `${head} À la dernière lecture (${at}), sans réponse\u00a0: ${silent.join(", ")}\u00a0; ${read}\u00a0: ${unread.join(", ")}. rundata.re ne sait pas ce qu'ils annoncent en ce moment.${gardees}`;
}

/**
 * Agendas not read this time (`all`), those left to the next question for want of subrequests apart (`remises`), and
 * those whose site answered but whose read failed (`illisibles`, cache.ts `illisible`): the others did not answer at the
 * read of `readAt`.
 */
export function agendasNonLus(all: string[], remises: string[] | undefined, readAt: string, now: Date, illisibles: string[] = []): string {
  const left = all.filter((n) => remises?.includes(n));
  const unread = all.filter((n) => !remises?.includes(n) && illisibles.includes(n));
  const silent = all.filter((n) => !remises?.includes(n) && !illisibles.includes(n));
  return [
    silent.length ? `Sans réponse à la dernière lecture de rundata.re (${when(readAt, now)}) : ${silent.join(", ")}.` : "",
    unread.length
      ? `${unread.length > 1 ? "Ces sites répondent" : "Ce site répond"}, mais rundata.re n'a pas pu ${unread.length > 1 ? "les" : "le"} lire à la dernière lecture (${when(readAt, now)})\u00a0: ${unread.join(", ")}.`
      : "",
    left.length ? `Lecture remise à la suivante : ${left.join(", ")}.` : "",
    `${all.length > 1 ? "Leurs" : "Ses"} événements peuvent manquer ici.`,
  ].filter(Boolean).join(" ");
}
