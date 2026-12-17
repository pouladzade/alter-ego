/*
 * Where a task may go that follows a link, such as from a job to the form of the
 * company. Nobody can list those websites beforehand, so the gate keeps a trail:
 * a website belongs to the task when one of its own steps led there. Other tabs
 * of the owner and websites with personal accounts never do.
 */

/** Websites with the owner's own accounts, money or messages. No job form is worth opening them. */
const PERSONAL = new RegExp(
  `(^|\\.)(${[
    '(accounts|myaccount|mail|drive|docs|calendar|photos|contacts|pay|payments|wallet|passwords)\\.google\\.com',
    '(outlook|onedrive)\\.(live|office|office365)\\.com',
    'icloud\\.com',
    'paypal\\.com',
    '(amazon|ebay)\\.(com|de|at|ch|fr|it|es|nl|co\\.uk)',
    '(facebook|instagram|messenger|whatsapp|twitter|x|tiktok|telegram|discord|reddit)\\.(com|org)',
    'elster\\.de',
  ].join('|')})$`,
);
/** Places to sign in, whoever runs them. */
const SIGN_IN = /^(accounts?|login|signin|sso|auth|appleid|banking|onlinebanking)\./;

function bare(host: string): string {
  return host.replace(/^www\./, '');
}

function parse(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** A public https website that is not one of the owner's personal accounts. */
export function isOpenWebsite(address: string): boolean {
  const url = parse(address);
  const host = url?.hostname ?? '';
  return (
    url?.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    // A name with letters at the end: no numbers, no names of the home network.
    /\.[a-z][a-z0-9-]+$/.test(host) &&
    !/\.(local|localhost|internal|intranet|lan|home|arpa)$/.test(host) &&
    !PERSONAL.test(host) &&
    !SIGN_IN.test(host)
  );
}

/** The address and every address hidden in it, as links that pass through a counter carry them. */
function addressesIn(address: string): string[] {
  const url = parse(address);
  return url
    ? [address, ...[...url.searchParams.values()].filter((value) => /^https?:\/\//i.test(value))]
    : [];
}

export class Trail {
  /** Websites this task has reached by its own steps. */
  private readonly reached = new Set<string>();
  /** Websites that a page of the trail links to. */
  private readonly linked = new Set<string>();
  /** Tabs from this place on were opened during the task; the ones before are the owner's. */
  private firstOwnTab: number | null = null;
  /** The tab the task began in. */
  private homeTab = 0;
  private begun = false;

  constructor(
    readonly start: string,
    /** The expert's own websites: they lead to the form, the form itself is elsewhere. */
    private readonly own: readonly string[],
  ) {
    for (const site of own) this.reached.add(bare(site));
    const url = parse(start);
    if (url && isOpenWebsite(start)) this.reached.add(bare(url.hostname));
  }

  /** Whether a step may be done on this page. */
  includes(address: string): boolean {
    const url = parse(address);
    return url !== null && isOpenWebsite(address) && this.reached.has(bare(url.hostname));
  }

  /** Whether this address may be typed in: only places the task has been or has seen a link to. */
  mayOpen(address: string): boolean {
    const all = addressesIn(address);
    return (
      all.length > 0 &&
      all.every((one) => {
        const host = bare(parse(one)?.hostname ?? '');
        return isOpenWebsite(one) && (this.reached.has(host) || this.linked.has(host));
      })
    );
  }

  /** Whether this is one of the expert's own websites. */
  isOwnSite(address: string | null): boolean {
    const host = bare(parse(address ?? '')?.hostname ?? '');
    return this.own.some((site) => bare(site) === host);
  }

  get hasBegun(): boolean {
    return this.begun;
  }

  opened(address: string): void {
    this.begun ||= sameAddress(address, this.start);
  }

  closing(index: number | null, current: number | null): void {
    const at = index ?? current;
    if (this.firstOwnTab === null || at === null) return;
    if (at < this.firstOwnTab) this.firstOwnTab -= 1;
    if (at === this.homeTab) this.homeTab = -1;
    else if (at < this.homeTab) this.homeTab -= 1;
  }

  /** Learns from an answer of the browser tool which page is open now, and in which tab. */
  arrived(address: string, tabs: { count: number; current: number }): void {
    if (this.firstOwnTab === null) {
      this.firstOwnTab = tabs.count;
      this.homeTab = tabs.current;
    }
    const ours = tabs.current === this.homeTab || tabs.current >= this.firstOwnTab;
    this.opened(address);
    const url = parse(address);
    if (ours && this.begun && url && isOpenWebsite(address)) {
      this.reached.add(bare(url.hostname));
    }
  }

  saw(links: readonly string[], page: string): void {
    for (const link of links) {
      const full = URL.canParse(link, page) ? new URL(link, page).href : '';
      for (const one of addressesIn(full)) {
        if (isOpenWebsite(one)) this.linked.add(bare(parse(one)?.hostname ?? ''));
      }
    }
  }
}

function sameAddress(a: string, b: string): boolean {
  const plain = (address: string): string => address.replace(/[?#].*$/, '').replace(/\/+$/, '');
  return plain(a) === plain(b);
}

/** The tabs in an answer of the browser tool; it lists them only when there are several. */
export function tabsIn(response: string): { count: number; current: number } {
  const text = response.split('### Snapshot')[0] ?? '';
  const lines = [...text.matchAll(/^- (\d+):( \(current\))? \[.*\]\(\S*\)/gm)];
  const current = lines.find((line) => line[2] !== undefined)?.[1];
  return lines.length === 0 || current === undefined
    ? { count: 1, current: 0 }
    : { count: lines.length, current: Number(current) };
}
