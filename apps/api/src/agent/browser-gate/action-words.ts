/**
 * The core's own list of words that mean "this goes out" or "this changes
 * something", in English and German. It is kept in one place so a wrong entry is
 * corrected for every task at once.
 */

const FINAL_START =
  /^(submit|send|resend|apply|buy|purchase|order|pay|post|publish|repost|delete|erase|sign(?! (in|out|up)\b)|place (your |the )?order|check ?out|book|reserve|donate|transfer|cancel (order|subscription|booking))\b/;
const FINAL_ANYWHERE = /\b(submit|send|buy|purchase|publish|delete|place order)\b/;
const FINAL_GERMAN =
  /(^|\s)(senden|absenden|abschicken|versenden|verschicken|einreichen|bewerben|kaufen|bestellen|bezahlen|zahlen|posten|veröffentlichen|löschen|unterschreiben|buchen|spenden|überweisen|kündigen)(?=$|[\s(])/;

/** "Easy Apply" opens a form and sends nothing; "apply filters" only narrows a list. */
const OPENER = /^(easy apply|einfach(e)? bewerb(en|ung)|continue applying|bewerbung fortsetzen)\b/;
const FILTER = /^(apply (the |current )?filters?|filter anwenden)\b/;

const CHANGING =
  /^(archive|move|mark|report|block|snooze|label|save|follow|unfollow|connect|message|like|react|comment|share|invite|withdraw|reply|forward|compose|remove|mute|accept|decline|confirm|edit|subscribe|unsubscribe|discard|set (job )?alert|archivieren|verschieben|(als .* )?markieren|melden|blockieren|zurückstellen|speichern|folgen|nicht mehr folgen|vernetzen|nachricht|gefällt mir|kommentieren|teilen|einladen|zurückziehen|antworten|allen antworten|weiterleiten|schreiben|entfernen|stummschalten|annehmen|ablehnen|bestätigen|bearbeiten|abonnieren|abbestellen|verwerfen)\b/;

/** Links that ask somebody to connect look like buttons and act like them. */
const CONNECT_LINK = /^(connect|vernetzen|invite .+ to connect)$/;

/** The usual words of each effect, for a role that names no buttons of its own. */
const EFFECT_WORDS = {
  communicate:
    /^(send|resend|connect|invite|reply|senden|absenden|abschicken|vernetzen|einladen|antworten|ohne (notiz|nachricht) senden)\b/,
  submit:
    /^(submit|send|apply|senden|absenden|abschicken|einreichen|bewerben|(jetzt )?bewerbung|bewerbung (jetzt )?(senden|absenden|abschicken|einreichen))\b/,
  publish:
    /^(post|publish|repost|comment|share|like|react|follow|posten|veröffentlichen|kommentieren|teilen|gefällt mir|folgen)\b/,
} as const;

/** A short link such as "Apply" or "Send now". A job title such as "Order Manager" is not one. */
const SHORT_FINAL =
  /^(submit|send|apply|buy|order|pay|post|publish|delete|sign)( (now|it|all|application|message|email|order|reply|comment|draft))?$/;

/** "Apply" on a job page leads to the form; the button under the form sends it. */
const APPLY =
  /^(apply\b|i.?m interested\b|start (your |the )?application\b|((jetzt|hier|online|direkt|gleich|zur|jetzt online) )*(bewerben|bewerbung)\b(?!.*(senden|absenden|abschicken|einreichen)))/;
const SENDS = /\b(submit|send)\b/;
/** Ways in that need an account, or that hand over the profile of another one. */
const ACCOUNT =
  /^((sign|log) ?(in|on|up)\b|register\b|(create|set up|open) (an |your |my |a )?(new |free |candidate )?(account|profile)\b|(hier |jetzt )?(registrieren|anmelden|einloggen)\b|(neues )?(konto|profil) (erstellen|anlegen)\b)/;
const OTHER_ACCOUNT =
  /\b(with|via|mit|using)\b.{0,12}\b(linkedin|indeed|google|facebook|xing|apple|github|microsoft|seek|stepstone)\b/;
const SECRET_FIELD =
  /^((new|your|confirm|repeat|re-?enter|choose( a)?|create( a)?|neues|ihr|dein) )*(password|passwort|kennwort|passphrase)\b|^(card number|kartennummer|kreditkarte\w*|credit card|cvc|cvv|iban)\b/;
/** Answers to what stands in the way of a page, such as a question about cookies. */
const ANSWERS =
  /^(accept|decline|reject|confirm|share my|annehmen|ablehnen|bestätigen|akzeptieren)\b/;

export function normalize(label: string): string {
  return label
    .normalize('NFKC')
    .replace(/[\p{Cf}\p{Co}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function words(label: string): number {
  return label.split(' ').length;
}

export function isOpener(label: string): boolean {
  return OPENER.test(label) || FILTER.test(label);
}

/** Opens the form of a job. Once something is filled in, the same words send it. */
export function isApply(label: string): boolean {
  return APPLY.test(label) && !SENDS.test(label);
}

export function needsAccount(label: string): boolean {
  return words(label) <= 8 && (ACCOUNT.test(label) || OTHER_ACCOUNT.test(label));
}

/** A field for a password or a card, by the words on it. A question that mentions one is not. */
export function isSecretField(label: string): boolean {
  return words(label) <= 5 && SECRET_FIELD.test(label);
}

export function isAnswerToPage(label: string): boolean {
  return ANSWERS.test(label);
}

/** For buttons: would pressing it send, buy, publish or delete something? */
export function isFinalButton(label: string): boolean {
  if (isOpener(label)) {
    return false;
  }
  return (
    FINAL_START.test(label) ||
    (words(label) <= 5 && FINAL_ANYWHERE.test(label)) ||
    (words(label) <= 8 && FINAL_GERMAN.test(label))
  );
}

/** For links and other clickable text, where long labels are usually content. */
export function isFinalText(label: string): boolean {
  if (isOpener(label)) {
    return false;
  }
  if (CONNECT_LINK.test(label)) {
    return true;
  }
  return SHORT_FINAL.test(label) || (words(label) <= 3 && FINAL_GERMAN.test(label));
}

/** For buttons: would pressing it change something without sending it? */
export function isChangingButton(label: string): boolean {
  return CHANGING.test(label);
}

/** Whether these are the usual words for one of the effects a task may have. */
export function isUsualFinal(label: string, effects: readonly string[]): boolean {
  return Object.entries(EFFECT_WORDS).some(
    ([effect, test]) => effects.includes(effect) && test.test(label) && !isOpener(label),
  );
}
