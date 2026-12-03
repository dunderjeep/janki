/**
 * The long version of every box and arrow on the One Phish map: how it happens
 * in practice, the facts and numbers worth knowing, real tools that do it, and
 * what goes wrong. Shown in the map's detail modal.
 *
 * Writing rules: plain words; name the mechanism (which log, which API, which
 * button), not just the idea. Vendor examples are examples, not a claim about
 * what Defendable runs. Story numbers (17 minutes, 09:31) are the story's.
 */

export type Deep = {
  /** One sentence: what this is for. */
  gist: string
  /** How it happens in practice, in order. */
  how: string[]
  /** Specifics: names, numbers, standards. */
  facts?: string[]
  /** Real products or services that do this. */
  tools?: string
  /** What goes wrong, or what people get wrong. */
  watch?: string[]
}

/** An arrow's key: "from>to". Arrows without both ends are annotations and have no details. */
export const edgeKey = (e: { from?: string; to?: string }) => (e.from && e.to ? `${e.from}>${e.to}` : null)

export const DEEP_BOX: Record<string, Deep> = {
  // ── Part one: the attack ──────────────────────────────────────────────────
  attacker: {
    gist: 'Someone who wants a working login at the shipping firm, usually to steal money or sell the access on.',
    how: [
      'Picks a target from public sources: the company website, LinkedIn, an old data leak with email addresses.',
      'Registers a lookalike domain or uses a mailbox they already broke into, so the mail passes the basic checks.',
      'Has an AI model write an invoice email in fluent Norwegian, in the tone of a real supplier.',
      'Links to a fake Microsoft or Google sign-in page run by a phishing kit that sits in the middle of the real login.',
      'When Kari signs in, the kit forwards everything to the real site and keeps the password and the session cookie.',
    ],
    facts: [
      'Adversary-in-the-middle (AiTM) kits such as the open-source Evilginx steal the session cookie after MFA has passed, so codes by SMS or app do not stop them.',
      'Phishing-resistant MFA (FIDO2 security keys, passkeys) does stop it: the key only signs for the real domain.',
      'ATT&CK names this Phishing: Spearphishing Link (T1566.002), then Valid Accounts: Cloud Accounts (T1078.004).',
      'Many intruders sell the access instead of using it. They are called initial access brokers.',
    ],
    watch: ['Perfect language is no longer a warning sign. AI removed the spelling mistakes people were trained to look for.'],
  },
  inbox: {
    gist: 'Kari’s mailbox in Microsoft 365 or Google Workspace, where the phish arrives.',
    how: [
      'The receiving server checks SPF, DKIM and DMARC: is this server allowed to send for that domain, and is the signature intact?',
      'The mail filter scores the message and its links. Below the threshold it is delivered to the inbox.',
      'Every delivery is logged in the message trace: sender, recipient, subject, verdict, time.',
    ],
    facts: [
      'SPF, DKIM and DMARC only prove the mail came from the domain it claims. A lookalike domain with its own valid records passes all three.',
      'The mailbox is also a place attackers hide: after a takeover they add inbox rules that forward or delete replies (ATT&CK T1114.003, Email Forwarding Rule).',
    ],
    tools: 'Exchange Online, Gmail.',
  },
  laptop: {
    gist: 'Kari’s work laptop. The click happens here, in her browser.',
    how: [
      'She opens the email and clicks the invoice link. The browser opens the fake sign-in page.',
      'Because she is signed in with the same work account everywhere, the stolen session is worth more than the laptop itself.',
      'If the link had led to a file instead, the attack could have run code here. Then the EDR agent is the main witness.',
    ],
    facts: ['ATT&CK: User Execution: Malicious Link (T1204.001).', 'A managed laptop reports its health (encryption, updates, EDR running) to the company’s device management, which sign-in rules can require.'],
    tools: 'Windows or macOS, managed by Microsoft Intune or Jamf.',
  },
  identity: {
    gist: 'Kari’s account: the real target. Whoever holds a valid session is Kari, as far as the cloud is concerned.',
    how: [
      'The attacker loads the stolen session cookie into their own browser and is signed in as Kari, with MFA already satisfied.',
      'From there they read mail, look for invoices to redirect, and set up ways back in: an inbox rule, a new MFA method, a consented app.',
      'Every one of those actions leaves a line in the sign-in and audit logs.',
    ],
    facts: [
      '“Identity is the new perimeter”: with cloud email and apps, there is no office network to defend, only accounts.',
      'Conditional Access rules (Microsoft) can demand a compliant device or a known location, which a stolen cookie on the attacker’s machine often fails.',
    ],
    tools: 'Microsoft Entra ID, Google Workspace, Okta.',
  },
  edr: {
    gist: 'An agent on the laptop that records what every program does and can cut the machine off the network.',
    how: [
      'Runs with deep access to the operating system: kernel callbacks and ETW on Windows, the Endpoint Security framework on macOS, eBPF on Linux.',
      'Records process starts with their parent (outlook.exe started msedge.exe), command lines, file writes, network connections and file hashes.',
      'Streams those events to the vendor’s cloud, where the vendor’s own detections also run.',
      'Takes orders back: isolate the machine, kill a process, collect files for investigation.',
    ],
    facts: [
      'Isolation keeps one channel open, to the EDR service itself, so analysts can still investigate the machine while it talks to nothing else.',
      'An MDR usually does not run its own agent. It reads the customer’s EDR through the vendor’s API.',
    ],
    tools: 'Microsoft Defender for Endpoint, CrowdStrike Falcon, SentinelOne.',
    watch: ['In a pure session-cookie theft the laptop may show little more than a browser visit. The EDR clue here is small: the browser opened a page on a brand-new domain.'],
  },
  mailf: {
    gist: 'The filter in front of the mailbox. It scans every message and can follow links when they are clicked.',
    how: [
      'Checks sender reputation, authentication results, attachments (often opened in a sandbox) and links.',
      'Rewrites links so a click goes through the filter first and the destination is checked at that moment.',
      'Logs every message and every click on a rewritten link, with user and time.',
      'After the fact, an admin can search for the message and pull it out of every mailbox that got it.',
    ],
    facts: [
      'Microsoft’s version of link rewriting is called Safe Links; the click log is what tells you who else clicked.',
      'A new domain often has no bad reputation yet, which is why fresh phishing domains get through.',
    ],
    tools: 'Microsoft Defender for Office 365, Google Workspace’s own protection, Proofpoint, Mimecast.',
  },
  signin: {
    gist: 'The record of every attempt to sign in to Kari’s account, successful or not.',
    how: [
      'Each sign-in writes a record: user, time, IP address, rough location, device, browser, app, whether MFA passed, which access rules applied.',
      'The identity provider adds its own risk judgement, such as atypical travel or an anomalous token.',
      'The records are read through an API or exported continuously to a log store.',
    ],
    facts: [
      'In Microsoft Entra ID the sign-in log is available at /auditLogs/signIns in Microsoft Graph, or streamed out with diagnostic settings to Log Analytics or Event Hubs.',
      'Entra keeps sign-in logs for 7 days on the free tier and 30 days with P1 or P2. Anything older must be exported, which is one reason MDRs collect them.',
      'Records can arrive a few minutes after the event, so detections look back over a window, not just the last second.',
    ],
    tools: 'Entra ID sign-in logs and Entra ID Protection, Google Workspace login audit, Okta System Log.',
  },
  collector: {
    gist: 'The intake: brings logs from every customer and every tool into the platform, around the clock, without losing any.',
    how: [
      'For each customer, an integration is set up once: the customer grants read access, for example by consenting to an app registration in their Microsoft tenant.',
      'Pull: the collector calls each vendor’s API on a schedule with that customer’s credentials and keeps a cursor of how far it has read.',
      'Push: some sources stream to it instead, through Event Hubs, Kafka or syslog. Agents such as Fluent Bit or Vector forward local logs.',
      'Every event is stamped with which customer it belongs to before anything else happens.',
      'It also watches for silence: a source that normally sends every minute and has sent nothing for 30 minutes raises its own alert.',
    ],
    facts: [
      'Delivery is at-least-once: after a crash it re-reads from the last cursor, so the next stage must tolerate duplicates.',
      'APIs throttle (HTTP 429). The collector must back off and catch up without dropping data.',
      'Customer credentials are the platform’s crown jewels: read access to hundreds of companies’ logs. They live in the secrets vault.',
    ],
    tools: 'Vendor connectors in Sentinel, Splunk or Elastic; Fluent Bit, Vector, Logstash; Kafka; custom code against vendor APIs.',
    watch: ['The quietest failure in monitoring is a source that stopped sending. Nothing alerts, so it looks like a calm night.'],
  },
  siem: {
    gist: 'The searchable store: every log cleaned into one shape, kept, and queried.',
    how: [
      'Ingest: take the raw events from the collector.',
      'Normalise: map each vendor’s field names to one schema, so “user” means the same thing in mail, EDR and sign-in data. Times become UTC.',
      'Enrich: add context, such as the country of an IP address, the user’s department, whether the device is managed.',
      'Store: recent data in fast, expensive storage; older data in cheap storage. Retention follows the contract and the law.',
      'Query: analysts and rules search it in the SIEM’s query language.',
    ],
    facts: [
      'Common schemas: Elastic Common Schema (ECS), the Open Cybersecurity Schema Framework (OCSF), Microsoft’s ASIM.',
      'Query languages: KQL in Microsoft Sentinel, SPL in Splunk, ES|QL and EQL in Elastic.',
      'Cost is usually per gigabyte ingested, so choosing what to collect is an engineering and a money decision.',
    ],
    tools: 'Microsoft Sentinel, Splunk, Elastic Security, Google Security Operations.',
  },
  detect: {
    gist: 'Rules that run over the data all the time and raise an alert when a pattern shows up.',
    how: [
      'Most rules are scheduled queries: every 5 minutes, look at the last 15 or 60 minutes. Some run on the stream as events arrive.',
      'Simple rule: one strong signal, such as a known bad file hash.',
      'Correlation rule, the One Phish case: the same user clicked a link to a new domain, then signed in from a new country, within 10 minutes.',
      'Each rule carries a severity and the ATT&CK techniques it covers, so gaps in coverage can be seen.',
      'Rules are tuned: exceptions for known travel or VPNs, until false alarms are rare enough that analysts trust them.',
    ],
    facts: [
      'Sigma is a vendor-neutral rule format, converted into KQL or SPL. It lets one rule run in many SIEMs.',
      'Rules are tested by replaying recorded logs, or by running safe attack simulations such as Atomic Red Team.',
      'This is what “monitoring” means in practice: machines watch everything, people only see what the rules raise.',
    ],
    tools: 'Sentinel analytics rules, Splunk correlation searches, Elastic detection rules, Sigma.',
    watch: ['Too many alerts is as bad as too few. Analysts who see hundreds of false alarms a day start to miss the real one.'],
  },
  case: {
    gist: 'One story out of many alerts: Kari’s three clues joined with a timeline, the people and machines involved, and a clock.',
    how: [
      'Alerts that share a user, a device or an IP inside a time window are grouped into one case (also called an incident).',
      'The case lists entities (Kari, her laptop, the attacker’s IP, the phishing URL) and a timeline of every event.',
      'It gets a severity and a response-time clock from the contract, and lands in the queue the analysts work from.',
      'Everything done about it is written into the case: who looked, what they found, what they did, when.',
    ],
    facts: [
      'Correlation is the point: three small clues that each look harmless become one obvious attack when lined up.',
      'The case record is also the evidence later, for the customer, the incident response team and any report to the authorities.',
    ],
    tools: 'Incidents in Microsoft Sentinel or Defender XDR, Splunk SOAR, TheHive, ServiceNow or Jira.',
  },
  ai: {
    gist: 'An AI model that reads the case first and hands the analyst a short summary with context.',
    how: [
      'Gets the case as structured data: alerts, entities, timeline.',
      'Looks up context: Kari’s normal sign-in countries, whether the domain is days old, what threat intel says about the IP.',
      'Writes a summary and a suggested verdict, with the evidence it used, so the analyst can check it.',
      'Suggests next steps. It does not take them.',
    ],
    facts: [
      'The case contains text the attacker wrote (the email). That is a prompt-injection risk: the email can try to give the AI instructions. OWASP lists Prompt Injection as LLM01 in its Top 10 for LLM apps.',
      'Keeping a human as the decider is the guardrail. The AI saves reading time; it does not press buttons.',
    ],
    tools: 'Microsoft Security Copilot, Google Gemini in Security Operations, or an LLM wired into the platform by its own engineers.',
  },
  analyst: {
    gist: 'A person in the 24/7 Security Operations Centre who decides whether a case is real and what to do about it.',
    how: [
      'Works a queue in shifts, highest severity first, against the response time in each customer’s contract.',
      'Checks the facts: did the sign-in from abroad succeed, did it pass MFA, did Kari actually enter her password on the fake page?',
      'Scopes it: did anyone else get the email, did anyone else click, what did the attacker do while signed in?',
      'Decides: false alarm (close with a note), or real (contain now, call the customer, maybe hand over to incident response).',
    ],
    facts: [
      'SOCs often work in tiers: L1 triages the queue, L2 investigates, L3 hunts and handles the hardest cases.',
      'Each customer has a runbook: who to call, at what hours, and which actions the SOC may take without asking first.',
    ],
    watch: ['Night shifts and alert fatigue are the human weak spots. Good rules and automation exist partly to protect the analyst’s attention.'],
  },
  git: {
    gist: 'Where the platform’s code, detection rules and infrastructure live as versioned text.',
    how: [
      'Every change is a commit with an author and a reason. Nothing changes in production that is not in Git first.',
      'Changes go in through pull requests, reviewed by someone else.',
      'Branch protection stops anyone, even admins, from pushing straight to main.',
    ],
    facts: ['Detection as code: a new rule is a file in Git, reviewed and tested like any code, so rules have history and can be rolled back.', 'CODEOWNERS files make sure the right team reviews changes to their part.'],
    tools: 'GitHub, GitLab, Azure DevOps.',
  },
  pipeline: {
    gist: 'The automatic path every change takes from Git to production: build, test, scan, deploy.',
    how: [
      'Triggered by a pull request or a merge.',
      'Builds the code and runs the tests. For a detection rule: checks the syntax and runs it against sample logs that must and must not alert.',
      'Runs security scans (below). A failing scan blocks the merge.',
      'Deploys: pushes containers to the cloud, or a rule to the SIEM through its API.',
    ],
    facts: [
      'Typical scans: SAST on the code (Semgrep, CodeQL), dependency scanning (npm audit, Dependabot), secret scanning (gitleaks), infrastructure scanning (Checkov, tfsec), container scanning (Trivy).',
      'Code written with AI help goes through exactly the same gates. The pipeline does not care who typed it.',
      'The pipeline itself has powerful access, so it is a target: the 2020 SolarWinds attack was planted through a build system.',
    ],
    tools: 'GitHub Actions, GitLab CI, Azure Pipelines.',
  },
  secrets: {
    gist: 'A locked store for the keys the platform needs: customer API credentials, database passwords, signing keys.',
    how: [
      'Programs ask the vault for a secret at run time, proving who they are. Secrets are never written in Git or in images.',
      'Each program gets only the secrets it needs (least privilege).',
      'Keys are rotated on a schedule, and some are issued fresh for each use and expire within minutes.',
      'Every read is logged, so unusual access can itself be detected.',
    ],
    facts: ['Pipelines can avoid stored cloud keys entirely with OIDC federation: the cloud trusts a short-lived token the pipeline gets for each run.', 'Secret scanning in the pipeline catches the common mistake of pasting a key into code.'],
    tools: 'HashiCorp Vault, Azure Key Vault, AWS Secrets Manager.',
  },
  terraform: {
    gist: 'Builds servers, networks, databases and permissions from code instead of clicks.',
    how: [
      'The desired setup is written in files (HCL). terraform plan shows exactly what would change.',
      'A reviewer reads the plan in the pull request. terraform apply makes the change.',
      'Terraform keeps a state file of what it built, stored remotely with a lock so two runs cannot collide.',
    ],
    facts: ['The state file can contain secrets, so it is protected like one.', 'Drift is when someone changes the cloud by hand; the next plan shows it.', 'Policy as code (Open Policy Agent, Checkov) can refuse plans that, for example, open a database to the internet.'],
    tools: 'Terraform, OpenTofu, Pulumi, Bicep.',
  },
  cloud: {
    gist: 'Where the whole platform runs: containers, databases and networks rented from a cloud provider.',
    how: [
      'Services run as containers, often on Kubernetes, scaled with load.',
      'Customer data is kept apart, by design and by access rules, and often in a chosen region for data-residency reasons.',
      'The cloud’s own audit logs (who changed what) are collected and watched, the same way customer logs are.',
      'Backups and a tested plan for losing a region.',
    ],
    facts: ['A security company is a prime target: breaking in once gives reach into every customer.', 'Cloud audit logs: Azure Activity Log, AWS CloudTrail, Google Cloud Audit Logs.'],
    tools: 'Azure, AWS or Google Cloud; Kubernetes (AKS, EKS, GKE).',
  },

  // ── Part two: zoomed out ──────────────────────────────────────────────────
  onephish: { gist: 'Kari’s case, shrunk to one card in a stack: the platform handles hundreds like it every day.', how: ['Every case runs through the same machinery as Part one.', 'Most are closed as false alarms or handled by a playbook; a few need a person for long.'] },
  soar: {
    gist: 'Playbooks: the common responses, written as automation that runs in seconds.',
    how: [
      'A case of a known type triggers a playbook, such as “confirmed phishing, user clicked”.',
      'The playbook gathers facts (who else got the mail), then proposes actions: revoke sessions, purge the mail, isolate the laptop.',
      'Risky steps wait for an analyst to approve with one click; safe ones run on their own.',
      'Every action and its result is written back into the case.',
    ],
    facts: ['Playbooks must be safe to run twice and must log what they changed, so a mistake can be undone.', 'Some vendors now do it in-product: Microsoft Defender XDR’s automatic attack disruption can disable a compromised user and contain devices by itself.'],
    tools: 'Microsoft Sentinel playbooks (Logic Apps), Splunk SOAR, Palo Alto Cortex XSOAR, Tines.',
  },
  pe: {
    gist: 'The team that builds and runs the platform: collector, SIEM, rules pipeline, automation, the cloud under it.',
    how: [
      'Builds integrations for new sources and keeps the old ones working when vendors change their APIs.',
      'Runs the platform reliably: monitoring of the platform itself, on-call, targets for how fast data must arrive.',
      'Builds tools that save analysts time: enrichment, playbooks, the AI summary.',
      'Keeps it secure and affordable: access control, secrets, cost per gigabyte.',
    ],
    facts: ['The job ad’s keywords map here: cloud, containers, Terraform, CI/CD, automation that reduces manual work.'],
  },
  red: {
    gist: 'Attackers on the payroll: they attack customers (with permission) to test whether the defence works.',
    how: [
      'Agree the scope and rules with the customer in writing.',
      'Attack like the real thing: phishing, stolen logins, moving inside the network.',
      'Afterwards, sit with the defenders (purple teaming): what was seen, what was missed, what rule to add.',
    ],
    facts: ['TIBER-EU is the European framework for intelligence-led red teaming of financial firms; Norway has its own version, TIBER-NO.'],
  },
  ir: {
    gist: 'Incident response: the team that takes over serious cases, removes the attacker and works out what happened.',
    how: [
      'Takes the case, its timeline and the logs from the platform.',
      'Collects evidence carefully (memory and disk images, logs) and records who handled it.',
      'Removes everything the attacker left behind, then helps bring systems back.',
      'Writes the report: what happened, how, what to change. Helps the customer meet reporting duties.',
    ],
    facts: [
      'NIST’s incident-handling guide (SP 800-61) splits the work into preparation; detection and analysis; containment, eradication and recovery; and lessons learned.',
      'Under GDPR a personal-data breach must be reported to the data protection authority (Datatilsynet in Norway) within 72 hours of becoming aware of it.',
    ],
  },
  advisory: {
    gist: 'Help before anything happens: risk, policy, compliance and practice.',
    how: ['Risk assessments and gap analyses against a framework such as NSM’s basic principles or ISO 27001.', 'Writing or reviewing security policies and incident plans.', 'Tabletop exercises: walking leaders through an attack like One Phish before it is real.'],
  },
  attackers: {
    gist: 'Everyone on the other side: criminal groups, initial access brokers, state actors.',
    how: ['Criminals mostly want money: ransomware, invoice fraud, selling access.', 'State groups want information and long-term access, and are patient.', 'Both use AI to write convincing lures, translate, and speed up their tooling.'],
  },
  customers: {
    gist: 'Companies that pay to be watched. Each one is an onboarding project before it is a source of signals.',
    how: [
      'Connect the sources: grant API access to their Microsoft or Google tenant, their EDR, their firewalls.',
      'Agree the runbook: contacts, hours, and response authority (what the SOC may do without calling).',
      'From then on, their logs flow in and cases flow back.',
    ],
  },
  vendors: { gist: 'The companies that make the sensors and the cloud the platform reads from and runs on.', how: ['Most integration work is calling their APIs, handling their rate limits and following their changes.', 'Partner programmes give MDRs multi-customer access and support.'], tools: 'Microsoft, CrowdStrike, SentinelOne, Palo Alto Networks, Fortinet, the big clouds.' },
  intel: {
    gist: 'Shared knowledge of what attackers use now: bad addresses, domains, file hashes, and how they operate.',
    how: ['Feeds arrive in machine-readable form and are matched against incoming logs.', 'Reports on new techniques become new detection rules.', 'Defenders also share back what they find.'],
    facts: ['Indicators (IOCs) are things like IPs and hashes; they change fast. Techniques (TTPs) change slowly and make better rules.', 'Common formats: STIX for the data, TAXII for exchanging it; MISP is a widely used sharing platform.', 'In Norway, NSM’s NorCERT and sector CERTs such as Nordic Financial CERT share warnings.'],
  },
  bdo: { gist: 'The accounting and advisory network Defendable was spun out of in 2020.', how: ['Still a partner: BDO offers Defendable’s services to its own clients.'] },
  dsa: {
    gist: 'Norway’s Digital Security Act (digitalsikkerhetsloven), in force since 1 October 2025.',
    how: ['Covers providers of essential services and some digital services.', 'Requires sound security measures and reporting of serious incidents.', 'For an MDR this means customers who must prove they detect and report, and who need the platform’s records to do it.'],
    facts: ['It implements the EU’s first NIS directive in Norwegian law.'],
  },
  nis2: {
    gist: 'The EU’s newer, wider directive on cyber security (Directive 2022/2555), on its way into Norwegian law through the EEA.',
    how: ['Covers many more sectors and medium-sized companies.', 'Makes management personally responsible for cyber risk.', 'Sets a reporting clock for significant incidents.'],
    facts: ['Reporting under NIS2: an early warning within 24 hours, an incident notification within 72 hours, a final report within one month.'],
  },
  nsm: {
    gist: 'Nasjonal sikkerhetsmyndighet, Norway’s National Security Authority, behind both laws.',
    how: ['Runs the national cyber security centre and NorCERT, which handles serious incidents and warnings.', 'Publishes the basic principles for ICT security that Norwegian organisations measure themselves against.'],
    facts: ['The basic principles are grouped as identify and map, protect and maintain, detect, and handle and recover.'],
  },
  mitre: {
    gist: 'MITRE ATT&CK: a public catalogue of how attackers operate, used as the shared map of what to detect.',
    how: ['Organised as tactics (the why: initial access, persistence, exfiltration…) and techniques (the how).', 'Each detection rule is tagged with the techniques it catches, so coverage and gaps show up on the matrix.'],
    facts: ['The Enterprise matrix has 14 tactics and around 200 techniques, each with an ID such as T1566 for Phishing.'],
  },
  owasp: {
    gist: 'The Open Worldwide Application Security Project: free lists of the most common risks in software.',
    how: ['The web Top 10 guides what the pipeline scans for and what code review looks at.', 'The Top 10 for LLM applications covers AI features, such as the triage step.'],
  },
  nist: {
    gist: 'The NIST Cybersecurity Framework: a common language for talking to a board about security.',
    how: ['Six functions: Govern, Identify, Protect, Detect, Respond, Recover.', 'An MDR mostly delivers Detect and Respond, and gives evidence for the rest.'],
    facts: ['Version 2.0 (February 2024) added Govern as the sixth function.'],
  },
  r_plat: { gist: 'The MDR platform: Part one’s machinery, running for every customer at once, 24 hours a day.', how: ['Same collector, SIEM, rules, cases and analysts, for many customers.', 'The engineering problem is doing it reliably, separately per customer, and at a cost that works.'] },
  r_def: { gist: 'Defendable: about a hundred people around the platform.', how: ['The SOC, incident response, red team and advisory all lean on the same data and the same platform.'] },
  r_world: { gist: 'Everything around Defendable that it depends on or answers to.', how: ['Attackers create the work, customers pay for it, vendors and intel feed it, laws and standards shape it.'] },
}

export const DEEP_EDGE: Record<string, Deep> = {
  'attacker>inbox': {
    gist: 'The phishing email is sent and delivered.',
    how: ['Sent from a lookalike domain or a hijacked real mailbox, often in a short burst to a few people at the firm.', 'The filter scores it; a new domain with clean records and no attachment can score as harmless.', 'Delivered to the inbox. The message trace now holds a record of it.'],
    facts: ['ATT&CK T1566.002, Spearphishing Link.'],
  },
  'inbox>laptop': {
    gist: 'Kari clicks the link and her browser opens the fake page.',
    how: ['If links are rewritten, the click goes through the mail filter first and is logged with her name.', 'The fake page looks exactly like the real sign-in page, because it is the real page, passed through the attacker’s proxy.'],
    facts: ['ATT&CK T1204.001, User Execution: Malicious Link.'],
  },
  'laptop>identity': {
    gist: 'Her password and her signed-in session are captured and reused by the attacker.',
    how: ['She types her password and approves MFA. The proxy passes both to the real site.', 'The real site returns a session cookie. The proxy keeps a copy.', 'The attacker imports the cookie into their own browser and is now signed in as Kari, from abroad.'],
    facts: ['ATT&CK T1557 (Adversary-in-the-Middle) and T1539 (Steal Web Session Cookie).', 'Only phishing-resistant MFA (FIDO2, passkeys) would have refused to sign for the fake domain.'],
  },
  'laptop>edr': {
    gist: 'The EDR agent records what happens on the laptop as it happens.',
    how: ['Every process start, with its parent and command line, every network connection, every file written.', 'Here: the browser was opened from the mail app and connected to a domain registered days ago.', 'Events stream to the EDR vendor’s cloud within seconds to minutes.'],
  },
  'inbox>mailf': {
    gist: 'Every incoming message passes the filter and is logged; every rewritten link click is logged too.',
    how: ['Verdict per message (delivered, junk, quarantined), with sender, recipients and URLs.', 'Click events: who clicked which URL, when, and whether it was allowed.'],
    facts: ['The click log is how the analyst later finds out who else clicked.'],
  },
  'identity>signin': {
    gist: 'Every sign-in to Kari’s account is written to the sign-in log.',
    how: ['Two entries matter here: Kari’s sign-in on the fake page (passed through, from her usual IP) and, four minutes later, the attacker’s session in use from another country.', 'The identity provider may add a risk flag such as atypical travel.'],
    facts: ['Sign-in records can take a few minutes to appear, which is why detections look back over a window.'],
  },
  'mailf>collector': {
    gist: 'The collector pulls the mail events into the platform.',
    how: ['Calls the mail vendor’s API on a schedule with this customer’s credentials, or receives a stream.', 'Stamps each event with the customer and keeps its cursor.'],
  },
  'edr>collector': {
    gist: 'The collector pulls the EDR’s events and alerts from the EDR vendor.',
    how: ['Usually by the vendor’s API or a streaming export (for example Defender XDR’s streaming API to Event Hubs).', 'Raw device events are large, so many MDRs take alerts plus selected events, and query the rest on demand.'],
  },
  'signin>collector': {
    gist: 'The collector pulls the sign-in logs.',
    how: ['From Microsoft Graph or a diagnostic-settings export to Event Hubs, for Entra ID; from the Admin SDK Reports API for Google Workspace.', 'Needs only read permission, granted once by the customer’s admin.'],
  },
  'collector>siem': {
    gist: 'Raw events are cleaned into one shape and stored.',
    how: ['Parse each vendor’s format, map fields to the common schema, convert times to UTC.', 'Drop duplicates from re-reads; enrich with geo-IP and user details.', 'Write to storage and index for search.'],
    facts: ['If the parsing breaks after a vendor changes a field, rules silently stop matching. Parsers need tests and monitoring too.'],
  },
  'siem>detect': {
    gist: 'Detection rules query the store over and over.',
    how: ['A scheduled rule runs, for example, every 5 minutes over the last hour of data.', 'The One Phish rule joins mail clicks and sign-ins on the user: a click to a new domain, then a sign-in from a new country, within 10 minutes.'],
    facts: ['The look-back window must be longer than the run interval plus log delay, or late events fall through the gap.'],
  },
  'detect>case': {
    gist: 'A rule that matches raises an alert, and alerts are grouped into a case.',
    how: ['The alert carries severity, the ATT&CK technique, and the matching events.', 'Alerts with the same user, device or IP in the same window join the same case instead of making three.', 'The case enters the queue with its response-time clock running.'],
  },
  'case>ai': {
    gist: 'The AI reads the case first and sends back a summary.',
    how: ['Gets the case data, looks up context (normal countries, domain age, intel on the IP).', 'Returns a short summary, a suggested verdict and the evidence behind it, written into the case.'],
    facts: ['The attacker wrote some of the text the AI reads, so its output is advice, never an action.'],
  },
  'case>analyst': {
    gist: 'The case, with its summary, reaches a human in the SOC.',
    how: ['It appears at the top of the queue because of its severity.', 'The analyst opens it, reads the summary, then checks the evidence underneath rather than trusting the summary.'],
    facts: ['This is where “monitoring” becomes a decision: people watch queues of cases, not raw logs.'],
  },
  'analyst>identity': {
    gist: 'Containment: cut the attacker off now, before they can do damage, and stop it spreading. Fixing everything comes after.',
    how: [
      '1. Kill the attacker’s sessions. Revoke all of Kari’s sign-in sessions and refresh tokens: in Entra ID the “Revoke sessions” action, or revokeSignInSessions in Microsoft Graph; in Google Workspace, sign the user out and reset sign-in cookies.',
      '2. Reset her password and check her MFA methods. Remove any method the attacker added; a new authenticator app is a classic way back in.',
      '3. Look for the doors they left open in those minutes: inbox rules that forward or hide mail, new mailbox delegates, OAuth apps she “consented” to, devices they registered. Remove them.',
      '4. Isolate the laptop with the EDR if there is any sign code ran on it. It stays reachable only by the EDR service, so analysts can still collect evidence.',
      '5. Pull the phish out of every mailbox that got it, and block the domain and sender. Check the click log for anyone else who clicked, and repeat steps 1–3 for them.',
      '6. Call the customer’s contact as the runbook says, and write every action with its time into the case.',
    ],
    facts: [
      'Who may press which button is agreed before any attack, in the contract and runbook: some actions are pre-approved, others need a call to the customer first.',
      'Revoking sessions does not end access tokens already issued. They live until they expire, typically around an hour, unless the app supports Microsoft’s Continuous Access Evaluation, which enforces revocation in near real time.',
      'Every action has a cost: isolation takes the laptop offline, a reset signs Kari out everywhere. That trade-off is why a person decides.',
      'Containment is the first part of “containment, eradication and recovery” in NIST’s incident-handling guide. Eradication removes what the attacker left; recovery gets Kari working again. A serious case goes to the IR team for those.',
      'In the story, it is 09:31, seventeen minutes from click to contained. Real contracts state response times per severity.',
    ],
    tools: 'Entra ID and Exchange admin, Microsoft Defender XDR (including automatic attack disruption), Google Workspace admin console, CrowdStrike Falcon network containment. Often run from a SOAR playbook.',
    watch: [
      'A password reset alone is not containment: the stolen session can keep working. Revoke sessions first.',
      'The forwarding rule survives everything above unless someone looks for it, and keeps sending invoices to the attacker.',
      'Blocking the attacker’s IP helps little; they change it in minutes.',
    ],
  },
  'analyst>git': {
    gist: 'What was learned becomes code: a better rule, a playbook, a test.',
    how: ['The analyst or a detection engineer writes or adjusts a rule (for example in Sigma or KQL) so the next case is caught sooner or with fewer false alarms.', 'Adds sample logs from this case as a test: the rule must fire on them.', 'Opens a pull request. Someone reviews it.'],
    facts: ['This loop is what makes an MDR better over time: every real case can improve detection for every customer.'],
  },
  'git>pipeline': {
    gist: 'Every merged change triggers the pipeline.',
    how: ['A webhook from Git starts a run.', 'The run checks out exactly that commit, so what is tested is what ships.'],
  },
  'pipeline>secrets': {
    gist: 'The pipeline reads the keys it needs from the vault, at run time.',
    how: ['Authenticates as itself, ideally with a short-lived OIDC token instead of a stored password.', 'Gets only the secrets this job needs; they never appear in logs.'],
  },
  'pipeline>terraform': {
    gist: 'For infrastructure changes, the pipeline runs Terraform.',
    how: ['terraform plan on the pull request, posted for review.', 'terraform apply after merge, with the approved plan.'],
  },
  'terraform>cloud': {
    gist: 'Terraform creates or changes the real resources in the cloud.',
    how: ['Calls the cloud provider’s APIs to create servers, networks, databases and permissions.', 'Records the result in its state file.'],
  },
  'cloud>case': {
    gist: 'The cloud runs the whole platform: everything from the collector to the case queue lives there.',
    how: ['If the cloud is down or breached, the monitoring is down or breached.', 'So the platform is monitored by the same methods it sells, with its own alerts and on-call.'],
  },
  'onephish>soar': {
    gist: 'Common cases like this one go to a playbook instead of being handled by hand each time.',
    how: ['The case type (confirmed phish, user clicked) matches a playbook.', 'The playbook does the containment steps from the contain arrow, asking the analyst to approve the risky ones.'],
  },
  'pe>r_plat': {
    gist: 'Platform engineering builds and runs the MDR platform.',
    how: ['Writes and deploys the collector, parsers, rules pipeline, automation and infrastructure.', 'Is on call when it breaks.'],
  },
  'red>r_plat': {
    gist: 'The red team attacks on purpose and checks whether the platform caught them.',
    how: ['Runs a planned attack against a consenting customer.', 'Compares what they did with what the platform raised.', 'Each miss becomes a new rule through the Git loop.'],
  },
  'r_plat>ir': {
    gist: 'Serious cases are handed to incident response.',
    how: ['When an attacker got further than one account, or the customer asks, IR takes over with the full timeline and logs.'],
  },
  'customers>r_def': {
    gist: 'Customers send two things: their signals, and the money that pays for watching them.',
    how: ['Signals: the logs from their sensors, through the collector.', 'Money: usually a subscription priced by size, such as users or devices.'],
  },
  'intel>r_def': {
    gist: 'Threat intelligence tells the platform what to look for.',
    how: ['Indicator feeds are matched against incoming logs automatically.', 'New attacker techniques become new rules.'],
  },
}
