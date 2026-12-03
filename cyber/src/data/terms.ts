/**
 * Every acronym and named idea, with what it stands for. Any text in the app
 * that contains one of the aliases gets a hover link to it.
 */
export type Term = {
  k: string
  aliases?: string[]
  x: string
  m: string
  /** Boxes on the One Phish map it belongs to. */
  box: string[]
  step: number
  group: 'Acronyms' | 'Ideas'
}

export const TERMS: Term[] = [
  { k: 'MDR', x: 'Managed Detection and Response', m: 'A company watches your systems 24/7 and responds to attacks for you. Defendable’s core service.', box: ['r_plat'], step: 19, group: 'Acronyms' },
  { k: 'EDR', x: 'Endpoint Detection and Response', m: 'An agent on each laptop or server. It records what programs do and can isolate the machine.', box: ['edr'], step: 4, group: 'Acronyms' },
  { k: 'SIEM', x: 'Security Information and Event Management', m: 'The searchable store. Logs from every source are cleaned into one shape and queried here.', box: ['siem'], step: 7, group: 'Acronyms' },
  { k: 'APT', aliases: ['APT', 'APTs'], x: 'Advanced Persistent Threat', m: 'A skilled, patient attacker, often a state group or a serious gang. It gets in quietly and stays for months. APT monitoring means watching for the small signs of someone already inside.', box: ['attackers', 'attacker'], step: 23, group: 'Acronyms' },
  { k: 'SOC', x: 'Security Operations Centre', m: 'The 24/7 team of analysts who read cases and decide what to do.', box: ['analyst'], step: 11, group: 'Acronyms' },
  { k: 'SOAR', x: 'Security Orchestration, Automation and Response', m: 'A playbook engine. It runs the common response steps on its own, and a human approves.', box: ['soar'], step: 20, group: 'Acronyms' },
  { k: 'IR', x: 'Incident Response', m: 'The team that takes over serious cases, cleans up and works out what happened.', box: ['ir'], step: 22, group: 'Acronyms' },
  { k: 'AI', x: 'Artificial Intelligence', m: 'Shows up three times. It writes the phish (step 2), summarises the case (step 10) and helps write code (step 14).', box: ['attacker', 'ai', 'pipeline'], step: 2, group: 'Acronyms' },
  { k: 'LLM', aliases: ['LLM', 'LLMs'], x: 'Large Language Model', m: 'The kind of AI that reads and writes text. OWASP keeps a separate Top 10 for apps built on them.', box: ['ai', 'owasp'], step: 25, group: 'Acronyms' },
  { k: 'CIA', x: 'Confidentiality, Integrity, Availability', m: 'The three things security protects. Secrets stay secret, data stays correct, systems stay up.', box: ['identity'], step: 12, group: 'Acronyms' },
  { k: 'API', aliases: ['API', 'APIs'], x: 'Application Programming Interface', m: 'How one program asks another for data. The collector pulls logs from vendor tools through their APIs.', box: ['collector', 'vendors'], step: 6, group: 'Acronyms' },
  { k: 'CI/CD', x: 'Continuous Integration and Continuous Delivery', m: 'The standard name for the pipeline. Every change is tested, scanned and deployed automatically.', box: ['pipeline'], step: 14, group: 'Acronyms' },
  { k: 'IaC', x: 'Infrastructure as Code', m: 'Servers, networks and permissions written as code. Terraform is the tool in this story.', box: ['terraform'], step: 16, group: 'Acronyms' },
  { k: 'ATT&CK', aliases: ['MITRE ATT&CK', 'ATT&CK'], x: 'Adversarial Tactics, Techniques, and Common Knowledge', m: 'MITRE’s public catalogue of how attackers operate. Detection rules map to it. MITRE is a US non-profit research organisation.', box: ['detect', 'mitre'], step: 8, group: 'Acronyms' },
  { k: 'OWASP', x: 'Open Worldwide Application Security Project', m: 'A non-profit that publishes the Top 10 risks for web apps and for LLM apps.', box: ['owasp', 'pipeline'], step: 25, group: 'Acronyms' },
  { k: 'NIST CSF', aliases: ['NIST CSF', 'NIST'], x: 'National Institute of Standards and Technology Cybersecurity Framework', m: 'Six functions. Govern, Identify, Protect, Detect, Respond, Recover. Used to explain security to management.', box: ['nist'], step: 25, group: 'Acronyms' },
  { k: 'NIS2', x: 'Network and Information Security Directive 2', m: 'The EU’s 2022 directive. It widens who must manage cyber risk and report incidents. It reaches Norway through the EEA.', box: ['nis2'], step: 24, group: 'Acronyms' },
  { k: 'NIS1', x: 'The first Network and Information Security Directive', m: 'The EU’s 2016 directive. Norway’s Digital Security Act implements it.', box: ['dsa'], step: 24, group: 'Acronyms' },
  { k: 'NSM', x: 'Nasjonal sikkerhetsmyndighet. The Norwegian National Security Authority.', m: 'Norway’s national authority for security. Publishes the basic principles for ICT security.', box: ['nsm'], step: 24, group: 'Acronyms' },
  { k: 'EEA', x: 'European Economic Area', m: 'The EU plus Norway, Iceland and Liechtenstein. EU rules like NIS2 reach Norway through it.', box: ['nis2'], step: 24, group: 'Acronyms' },
  { k: 'ICT', x: 'Information and Communication Technology', m: 'Computers, networks and the services on them. NSM’s principles use this word.', box: ['nsm'], step: 24, group: 'Acronyms' },
  { k: 'BDO', x: 'Binder Dijker Otte', m: 'An international accounting and advisory network, named after its founders. Its Norwegian firm spun out Defendable in 2020.', box: ['bdo'], step: 23, group: 'Acronyms' },
  { k: 'SSRF', x: 'Server-Side Request Forgery', m: 'Tricking a server into fetching an address it should not reach, such as an internal service. Part of A01 since 2025.', box: ['collector'], step: 6, group: 'Acronyms' },
  { k: 'XSS', x: 'Cross-Site Scripting', m: 'Getting a site to run an attacker’s script in someone else’s browser. A kind of injection.', box: ['pipeline'], step: 14, group: 'Acronyms' },
  { k: 'TLS', x: 'Transport Layer Security', m: 'The encryption behind https. It needs a valid certificate.', box: ['cloud'], step: 17, group: 'Acronyms' },
  { k: 'HSTS', x: 'HTTP Strict Transport Security', m: 'A header that tells browsers to use https for this site from now on.', box: ['cloud'], step: 17, group: 'Acronyms' },
  { k: 'CSP', x: 'Content Security Policy', m: 'A header that lists where a page may load scripts and frames from. A strong defence against XSS.', box: ['cloud'], step: 17, group: 'Acronyms' },
  { k: 'MFA', aliases: ['MFA', '2FA'], x: 'Multi-Factor Authentication', m: 'A second proof besides the password, such as an app code or a key. It would have stopped Kari’s stolen password.', box: ['identity'], step: 3, group: 'Acronyms' },
  { k: 'CVE', aliases: ['CVE', 'CVEs'], x: 'Common Vulnerabilities and Exposures', m: 'The public ID for a known flaw in a product, such as CVE-2025-12345. npm audit reports them for your packages.', box: ['intel', 'pipeline'], step: 23, group: 'Acronyms' },
  { k: 'Digital Security Act', x: 'Digitalsikkerhetsloven', m: 'Norway’s law for important digital services. In force since 1 October 2025.', box: ['dsa'], step: 24, group: 'Ideas' },
  { k: 'Assume breach', aliases: ['Assume breach', 'assume breach', 'Assume access', 'assume access'], x: 'A planning stance', m: 'Plan as if attackers are already inside. Prevention alone fails sooner or later. Defendable says it as assume access. It is how you catch an APT.', box: ['identity', 'r_plat'], step: 3, group: 'Ideas' },
  { k: 'Identity is the new perimeter', x: 'A slogan', m: 'Attackers mostly log in with stolen accounts. So the account matters more than the network wall.', box: ['identity'], step: 3, group: 'Ideas' },
  { k: 'Correlation', x: 'Joining clues', m: 'Many small signals become one case. Without it analysts drown in alerts.', box: ['case'], step: 9, group: 'Ideas' },
  { k: 'Detection as code', x: 'Rules as software', m: 'Detection rules live in Git and get reviewed, tested and versioned like any other code.', box: ['git', 'detect'], step: 13, group: 'Ideas' },
  { k: 'Least privilege', x: 'Only the keys you need', m: 'Each service gets only the access it needs, and keys rotate.', box: ['secrets'], step: 15, group: 'Ideas' },
]

export const TERM_BY: Record<string, Term> = Object.fromEntries(TERMS.map((t) => [t.k, t]))

const ALIASES: [string, string][] = TERMS.flatMap((t) => (t.aliases ?? [t.k]).map((a) => [a, t.k] as [string, string]))
  .sort((a, b) => b[0].length - a[0].length)
export const ALIAS_TO_TERM: Record<string, string> = Object.fromEntries(ALIASES)
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
/** Group 1 is the character before; group 2 is the alias. */
export const termPattern = () => new RegExp(`(^|[^A-Za-z0-9/])(${ALIASES.map((a) => esc(a[0])).join('|')})(?![A-Za-z0-9])`, 'g')
