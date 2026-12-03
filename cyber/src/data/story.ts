/**
 * A story is one map, built a box or an arrow at a time, with a line to say at
 * each step. Part one follows one attack; Part two zooms out in rings. Nothing
 * ever moves: a box drawn at step 3 sits in the same place at step 25.
 *
 * One Phish is the first story. Another (your own laptop) uses the same shapes.
 */

export type Own = 'me' | 'def' | 'cust' | 'att' | 'out' | 'law' | 'std'
export type Fs = 'sig' | 'dec' | 'act' | 'floor'
export type Lane = 'cust' | 'sensor' | 'plat' | 'people' | 'build'

export type Box = { id: string; s: number; x: number; y: number; w: number; h: number; label: string; kind: string; cls: string; part: 1 | 2 }
export type Ring = { id: string; s: number; x: number; y: number; w: number; h: number; label: string; sub: string; rx: number }
export type Edge = {
  s: number; part: 1 | 2; from?: string; to?: string; pts: string
  /** Drawn on the map, where there is room. */
  lab?: string; lx?: number; ly?: number; a?: 'start' | 'middle' | 'end'
  /** What the arrow means, always, even where the drawing has no room to say it. */
  verb?: string
  cls?: 'resp' | 'ann'
  nohead?: boolean
  textonly?: boolean
}
export type Info = {
  own: Own
  also?: 'out'
  lane?: Lane
  /** Where a Part one box lives on the zoomed-out map. */
  seam?: string
  madeBy?: string
  fs?: Fs
  term?: string
  role: string
  /** What plays this part in your own setup: you run a very small MDR for yourself. */
  yours?: string
  open1?: boolean
}
export type Step = { title: string; draw: string; say: string; note: string; term?: [string, string] }

export type Story = {
  id: string
  title: string
  boxes: Box[]
  rings: Ring[]
  edges: Edge[]
  parent: Record<string, string>
  info: Record<string, Info>
  steps: Step[]
  /** The last step of Part one. */
  partOneEnd: number
  failsafe: { title: string; say: string; note: string }
  /** The whole model as one read-aloud passage; [words] are the names to blank. */
  sayBack: string[]
}

type BoxT = [string, number, number, number, number, number, string, string, string]
const boxes = (part: 1 | 2, rows: BoxT[]): Box[] =>
  rows.map(([id, s, x, y, w, h, label, kind, cls]) => ({ id, s, x, y, w, h, label, kind, cls, part }))

export const ONE_PHISH: Story = {
  id: 'one-phish',
  title: 'One Phish',
  partOneEnd: 18,
  boxes: [
    ...boxes(1, [
      ['laptop', 1, 15, 200, 150, 44, 'Laptop', 'CUSTOMER', 'core'],
      ['attacker', 2, 15, 15, 150, 44, 'Attacker', 'THREAT', 'threat'],
      ['inbox', 2, 15, 110, 150, 44, 'Inbox', 'CUSTOMER', 'core'],
      ['identity', 3, 15, 290, 150, 44, 'Login', 'CUSTOMER', 'core'],
      ['edr', 4, 205, 200, 140, 44, 'EDR agent', 'SENSOR', 'sensor'],
      ['mailf', 5, 205, 110, 140, 44, 'Mail filter', 'SENSOR', 'sensor'],
      ['signin', 5, 205, 290, 140, 44, 'Sign-in logs', 'SENSOR', 'sensor'],
      ['collector', 6, 385, 195, 170, 44, 'Collector', 'PLATFORM', 'core'],
      ['siem', 7, 610, 195, 170, 44, 'SIEM', 'PLATFORM', 'core'],
      ['detect', 8, 610, 290, 170, 44, 'Detection rules', 'PLATFORM', 'core'],
      ['case', 9, 610, 385, 170, 44, 'Case', 'PLATFORM', 'core'],
      ['ai', 10, 815, 385, 90, 44, 'AI triage', 'AI', 'ai'],
      ['analyst', 11, 385, 385, 170, 44, 'SOC analyst', 'PEOPLE', 'people'],
      ['git', 13, 15, 560, 150, 44, 'Git', 'BUILD', 'build'],
      ['pipeline', 14, 205, 560, 140, 44, 'Pipeline', 'BUILD', 'build'],
      ['secrets', 15, 205, 470, 140, 44, 'Secrets vault', 'BUILD', 'build'],
      ['terraform', 16, 385, 560, 170, 44, 'Terraform', 'BUILD', 'build'],
      ['cloud', 17, 610, 560, 170, 44, 'Cloud', 'BUILD', 'build'],
    ]),
    ...boxes(2, [
      ['back2', 19, 377, 222, 170, 44, '', '', 'core back'],
      ['back1', 19, 371, 216, 170, 44, '', '', 'core back'],
      ['onephish', 19, 365, 210, 170, 44, 'One Phish', 'CASE', 'core'],
      ['soar', 20, 365, 300, 190, 44, 'SOAR playbooks', 'AUTOMATION', 'core'],
      ['pe', 21, 345, 420, 230, 44, 'Platform engineering', 'YOU', 'core you'],
      ['red', 22, 215, 200, 100, 44, 'Red team', 'SERVICE', 'core'],
      ['ir', 22, 605, 200, 100, 44, 'IR team', 'SERVICE', 'core'],
      ['advisory', 22, 215, 300, 100, 44, 'Advisory', 'SERVICE', 'core'],
      ['attackers', 23, 385, 22, 150, 44, 'Attackers + AI', 'THREAT', 'threat'],
      ['customers', 23, 200, 545, 150, 44, 'Customers', 'CUSTOMER', 'core'],
      ['vendors', 23, 370, 545, 150, 44, 'Vendors', 'EDR, CLOUD', 'sensor'],
      ['intel', 23, 540, 545, 150, 44, 'Threat intel', 'FEEDS', 'sensor'],
      ['bdo', 23, 710, 545, 150, 44, 'BDO', 'PARTNER', 'sensor'],
      ['dsa', 24, 22, 150, 165, 44, 'Digital Security Act', 'LAW', 'law'],
      ['nis2', 24, 22, 225, 165, 44, 'NIS2', 'COMING', 'law'],
      ['nsm', 24, 22, 300, 165, 44, 'NSM', 'AUTHORITY', 'law'],
      ['mitre', 25, 733, 150, 165, 44, 'MITRE ATT&CK', 'STANDARD', 'std'],
      ['owasp', 25, 733, 225, 165, 44, 'OWASP Top 10', 'STANDARD', 'std'],
      ['nist', 25, 733, 300, 165, 44, 'NIST CSF', 'STANDARD', 'std'],
    ]),
  ],
  rings: [
    { id: 'r_world', s: 23, x: 10, y: 10, w: 900, h: 605, label: 'Norway and Europe', sub: '', rx: 28 },
    { id: 'r_def', s: 21, x: 200, y: 80, w: 520, h: 440, label: 'Defendable', sub: 'becoming defendable', rx: 24 },
    { id: 'r_plat', s: 19, x: 345, y: 165, w: 230, h: 215, label: 'MDR platform, 24/7', sub: '', rx: 16 },
  ],
  edges: [
    { s: 2, part: 1, from: 'attacker', to: 'inbox', pts: '90,59 90,106', lab: 'phish', lx: 100, ly: 85 },
    { s: 2, part: 1, from: 'inbox', to: 'laptop', pts: '90,154 90,196', lab: 'click', lx: 100, ly: 178 },
    { s: 3, part: 1, from: 'laptop', to: 'identity', pts: '90,244 90,286', lab: 'stolen login', lx: 100, ly: 268 },
    // Defendable's stance: plan as if the attacker is already in.
    { s: 3, part: 1, pts: '', lab: 'assume access', lx: 90, ly: 360, a: 'middle', cls: 'ann', textonly: true },
    { s: 3, part: 1, pts: '', lab: 'they will get in', lx: 90, ly: 374, a: 'middle', cls: 'ann', textonly: true },
    { s: 4, part: 1, from: 'laptop', to: 'edr', pts: '165,222 201,222', verb: 'every program it runs' },
    { s: 5, part: 1, from: 'inbox', to: 'mailf', pts: '165,132 201,132', verb: 'every email it gets' },
    { s: 5, part: 1, from: 'identity', to: 'signin', pts: '165,312 201,312', verb: 'every sign-in' },
    { s: 6, part: 1, from: 'mailf', to: 'collector', pts: '345,132 365,132 365,205 381,205', lab: 'telemetry', lx: 372, ly: 170 },
    { s: 6, part: 1, from: 'edr', to: 'collector', pts: '345,222 381,222', verb: 'telemetry' },
    { s: 6, part: 1, from: 'signin', to: 'collector', pts: '345,312 365,312 365,231 381,231', verb: 'telemetry' },
    { s: 7, part: 1, from: 'collector', to: 'siem', pts: '555,217 606,217', lab: 'clean', lx: 580, ly: 209, a: 'middle' },
    { s: 8, part: 1, from: 'siem', to: 'detect', pts: '695,239 695,286', lab: 'query', lx: 705, ly: 265 },
    { s: 9, part: 1, from: 'detect', to: 'case', pts: '695,334 695,381', lab: 'alert', lx: 705, ly: 360 },
    { s: 10, part: 1, from: 'case', to: 'ai', pts: '780,407 811,407', verb: 'read first, summary back' },
    { s: 11, part: 1, from: 'case', to: 'analyst', pts: '610,407 559,407', verb: 'case and summary' },
    { s: 12, part: 1, from: 'analyst', to: 'identity', pts: '385,415 190,415 190,325 169,325', lab: 'contain', lx: 287, ly: 432, a: 'middle', cls: 'resp' },
    { s: 13, part: 1, from: 'analyst', to: 'git', pts: '470,429 470,530 90,530 90,556', lab: 'lesson becomes a rule', lx: 400, ly: 546, a: 'middle' },
    { s: 14, part: 1, from: 'git', to: 'pipeline', pts: '165,582 201,582', verb: 'every change' },
    { s: 15, part: 1, from: 'pipeline', to: 'secrets', pts: '275,560 275,518', lab: 'reads', lx: 283, ly: 540 },
    { s: 16, part: 1, from: 'pipeline', to: 'terraform', pts: '345,582 381,582', verb: 'deploys with' },
    { s: 17, part: 1, from: 'terraform', to: 'cloud', pts: '555,582 606,582', verb: 'builds' },
    { s: 17, part: 1, from: 'cloud', to: 'case', pts: '695,556 695,520', lab: 'runs the platform', lx: 695, ly: 512, a: 'middle', cls: 'ann', nohead: true, verb: 'runs the whole platform' },
    { s: 19, part: 2, pts: '', lab: 'assume breach', lx: 460, ly: 368, a: 'middle', cls: 'ann', textonly: true },
    { s: 20, part: 2, from: 'onephish', to: 'soar', pts: '455,266 455,296', verb: 'common cases' },
    { s: 21, part: 2, from: 'pe', to: 'r_plat', pts: '460,420 460,384', verb: 'builds and runs' },
    { s: 22, part: 2, from: 'red', to: 'r_plat', pts: '315,222 341,222', verb: 'attacks on purpose, checks it was caught' },
    { s: 22, part: 2, from: 'r_plat', to: 'ir', pts: '575,222 601,222', verb: 'serious cases' },
    { s: 23, part: 2, from: 'customers', to: 'r_def', pts: '275,545 275,524', verb: 'signals and money' },
    { s: 23, part: 2, from: 'intel', to: 'r_def', pts: '615,545 615,524', verb: 'what to look for' },
  ],
  parent: {
    onephish: 'r_plat', soar: 'r_plat', r_plat: 'r_def', pe: 'r_def', red: 'r_def', ir: 'r_def', advisory: 'r_def', r_def: 'r_world',
    attackers: 'r_world', customers: 'r_world', vendors: 'r_world', intel: 'r_world', bdo: 'r_world',
    dsa: 'r_world', nis2: 'r_world', nsm: 'r_world', mitre: 'r_world', owasp: 'r_world', nist: 'r_world',
  },
  info: {
    laptop: { own: 'cust', lane: 'cust', seam: 'customers', role: 'Kari’s work laptop at the shipping firm. The place the attack lands.', yours: 'Your Ubuntu laptop. Checked under My systems.' },
    attacker: { own: 'att', lane: 'cust', seam: 'attackers', role: 'Sends an AI-written invoice in perfect Norwegian. Wants Kari’s login.', yours: 'Anyone on the internet who finds app.cliffordcoulter.com.' },
    inbox: { own: 'cust', lane: 'cust', seam: 'customers', role: 'Kari’s mailbox. The phish arrives here.', yours: 'Your Gmail, which janki’s Mail app reads.' },
    identity: { own: 'cust', lane: 'cust', seam: 'customers', role: 'Kari’s account. The real target. Identity is the new perimeter.', yours: 'Your Google and Bluesky accounts. They are janki’s sign-in.' },
    edr: { own: 'cust', also: 'out', lane: 'sensor', seam: 'customers', madeBy: 'vendors', fs: 'sig', term: 'EDR', role: 'Records what every program on the laptop does. It saw the browser open the fake page.', yours: 'Nothing yet. A laptop scan is the next slice.' },
    mailf: { own: 'cust', also: 'out', lane: 'sensor', seam: 'customers', madeBy: 'vendors', fs: 'sig', role: 'Scans incoming email. It saw the phish arrive.', yours: 'Gmail’s own spam and phishing filter.' },
    signin: { own: 'cust', also: 'out', lane: 'sensor', seam: 'customers', madeBy: 'vendors', fs: 'sig', role: 'The record of every login. It saw a login from abroad four minutes after the click.', yours: 'Auth.js sign-ins, limited to your accounts by AUTH_ALLOW.' },
    collector: { own: 'me', lane: 'plat', seam: 'r_plat', fs: 'sig', term: 'API', role: 'Pulls logs from many customers and many tools, by API or by agent. Runs 24/7 and must never drop data.', yours: 'The Run checks button. It probes janki from the outside.' },
    siem: { own: 'me', lane: 'plat', seam: 'r_plat', fs: 'sig', term: 'SIEM', role: 'Cleans raw logs into one shape and stores them where analysts can search. Ingest, normalise, store, query.', yours: 'The cyber.results table. Every result, kept with its evidence.' },
    detect: { own: 'me', lane: 'plat', seam: 'r_plat', fs: 'dec', term: 'ATT&CK', role: 'Rules that run over the data. A strange link, then a login from a new country, inside ten minutes, means trouble.', yours: 'The rule inside each check, such as “every API answers 401 without a session”.' },
    case: { own: 'me', lane: 'plat', seam: 'onephish', fs: 'dec', role: 'Three clues joined into one story with a timeline. Correlation is the whole point.', yours: 'A failing check on this dashboard.' },
    ai: { own: 'me', lane: 'plat', seam: 'r_plat', fs: 'dec', term: 'AI', role: 'Reads the case first. Writes a summary and pulls in context about Kari. It suggests. A human decides.', yours: 'Claude, when you ask it to explain a finding.' },
    analyst: { own: 'def', lane: 'people', seam: 'r_def', fs: 'dec', term: 'SOC', role: 'A person in the 24/7 Security Operations Centre. Decides the case is real and contains it.', yours: 'You. You read the result and decide what to fix.' },
    git: { own: 'me', lane: 'build', seam: 'pe', fs: 'floor', role: 'Where rules, code and infrastructure live as versioned text. Detection as code starts here.', yours: 'The janki repo.' },
    pipeline: { own: 'me', lane: 'build', seam: 'pe', fs: 'floor', term: 'CI/CD', role: 'Every change runs through it. Tests, security scans, then deploy. AI-written code goes through the same gates.', yours: 'npm, next build and the Railway deploy. No security scan yet.' },
    secrets: { own: 'me', lane: 'build', seam: 'pe', fs: 'floor', role: 'Holds the keys the platform needs to reach customer systems. Never in Git. Least privilege, and keys rotate.', yours: '.env.local and Railway variables. Never in Git.' },
    terraform: { own: 'me', lane: 'build', seam: 'pe', fs: 'floor', term: 'IaC', role: 'Builds servers, networks and permissions from code. Plan shows the change. Apply makes it.', yours: 'Railway’s settings, clicked in by hand. Not code yet.' },
    cloud: { own: 'me', lane: 'build', seam: 'pe', fs: 'floor', role: 'Where it all runs, in containers. Watched by the same kind of monitoring Defendable sells.', yours: 'Railway, running janki and its Postgres.' },
    r_plat: { own: 'me', term: 'MDR', role: 'The machinery from Part one. Hundreds of cases a day, for many customers, through the same software.' },
    r_def: { own: 'def', role: 'About a hundred people. Spun out of BDO Norway in 2020. The motto is that perfect security is not attainable, but becoming defendable is.' },
    r_world: { own: 'out', role: 'Everything around Defendable. Attackers, customers, suppliers, partners, law and shared standards.' },
    onephish: { own: 'me', fs: 'dec', role: 'Kari’s case. The whole Part one map, now a single card in a stack of many.', open1: true },
    soar: { own: 'me', fs: 'act', term: 'SOAR', role: 'Playbooks that run the common responses on their own. The analyst approves. Step 12’s contain arrow, turned into code.' },
    pe: { own: 'me', fs: 'floor', role: 'The team that builds and runs the platform for everyone above it. This is the job.' },
    red: { own: 'def', role: 'Attacks customers on purpose and checks the platform caught it. Their findings become new rules.' },
    ir: { own: 'def', fs: 'act', term: 'IR', role: 'Takes over serious cases. Cleans up and works out what happened. Needs the platform’s logs and timeline.' },
    advisory: { own: 'def', role: 'Helps customers prepare before anything happens. Risk, policy and compliance work.' },
    attackers: { own: 'att', role: 'Criminals and state groups. They use AI too, as in step 2. The patient ones are APTs. They get in, stay quiet for months, and look for what they came for.' },
    customers: { own: 'cust', fs: 'sig', role: 'Companies that pay Defendable to watch them. Kari’s firm is one. They send in the signals.' },
    vendors: { own: 'out', fs: 'sig', role: 'Make the sensors and the cloud. Most integration work means calling their APIs.' },
    intel: { own: 'out', fs: 'sig', role: 'Feeds of known bad addresses, files and techniques. They tell the rules what to look for.' },
    bdo: { own: 'out', term: 'BDO', role: 'The accounting and advisory network Defendable came from. It still offers Defendable’s services to its own clients.' },
    dsa: { own: 'law', term: 'Digital Security Act', role: 'Norway’s digitalsikkerhetsloven. In force since 1 October 2025. Implements the first NIS directive.' },
    nis2: { own: 'law', term: 'NIS2', role: 'The EU’s newer and wider directive. On its way into Norwegian law through the EEA.' },
    nsm: { own: 'law', term: 'NSM', role: 'The national authority behind both. Publishes the basic principles for ICT security that customers measure against.' },
    mitre: { own: 'std', term: 'ATT&CK', role: 'The public catalogue of attacker techniques. Detection rules in step 8 map to it.' },
    owasp: { own: 'std', term: 'OWASP', role: 'Top 10 lists of common risks in web apps and in LLM apps. The pipeline in step 14 scans for them.' },
    nist: { own: 'std', term: 'NIST CSF', role: 'Six functions for talking to a board. Govern, Identify, Protect, Detect, Respond, Recover.' },
  },
  failsafe: {
    title: 'The failsafe',
    say: '“Defendable turns signals into decisions into action, 24/7. I build the machinery that makes that fast and safe.”',
    note: 'Three boxes and a floor. Any question they ask lands somewhere on it. Sensors and logs are Signals. Analysts and AI are Decide. Containment is Act. Pipelines, Terraform and secrets are the floor.',
  },
  steps: [
    { title: 'The laptop', draw: 'One box, left of centre. Label it Laptop.', say: '“Every attack in this story lands on one person at one laptop.”', note: 'Kari works in finance at a 200-person shipping firm in Bergen. It is Tuesday, 09:14.', term: ['CUSTOMER', 'Something the customer owns. Defendable watches it but does not run it.'] },
    { title: 'The email', draw: 'Inbox above the laptop, Attacker at the top. Arrows down.', say: '“It starts as an email. AI wrote it in perfect Norwegian, so it looks like a real invoice.”', note: 'Two boxes in one step, because an email means nothing without a sender and a reader. This is the first place AI shows up. It helps the attacker.', term: ['THREAT', 'The only box on the page Defendable does not want there.'] },
    { title: 'The real target', draw: 'A box below the laptop. Arrow down.', say: '“She clicks and types her password into a fake page. The attacker wanted the login all along.”', note: 'Most breaches today start with a stolen login. Identity is the new perimeter. Write assume access under Login. Defendable plans as if the attacker will get in, so everything to the right exists to catch them fast.' },
    { title: 'The first witness', draw: 'A box to the right of the laptop. Short arrow across.', say: '“An agent on the laptop records what every program does. It saw the browser open that page.”', note: 'EDR stands for Endpoint Detection and Response.', term: ['SENSOR', 'Something that watches and reports. It makes signals and decides nothing.'] },
    { title: 'Two more witnesses', draw: 'Two more sensors, beside Inbox and beside Login.', say: '“The mail filter saw the email arrive. The sign-in logs saw a login from abroad four minutes later.”', note: 'Three sensors, three small clues. None of them alone looks like an attack.' },
    { title: 'Where my work starts', draw: 'One box in the middle. Three arrows converge on it.', say: '“All three clues flow into one place. Everything from here on is software we build.”', note: 'The collector pulls logs from many customers and many tools, by API or by agent. It runs 24/7 and must never drop data.', term: ['PLATFORM', 'Software Defendable builds and runs for itself. The job lives here.'] },
    { title: 'One searchable store', draw: 'A box to the right. Arrow across.', say: '“Raw logs get cleaned into one shape and stored where analysts can search them.”', note: 'SIEM stands for Security Information and Event Management. Same shape as the BorealNet lakehouse. Ingest, normalise, store, query. Logs must be tamper-proof, which is integrity.' },
    { title: 'The rule', draw: 'A box below the SIEM. Arrow down.', say: '“A rule runs over the data. A strange link, then a login from a new country, inside ten minutes, means trouble.”', note: 'Rules map to MITRE ATT&CK, the public catalogue of attacker techniques. This one is phishing followed by a stolen account.' },
    { title: 'Three clues, one story', draw: 'A box below the rule. Arrow down.', say: '“The rule fires. Three clues become one case with a timeline.”', note: 'Correlation is the whole point. Analysts drown if every clue is its own alert.' },
    { title: 'AI reads it first', draw: 'A small box to the right of Case. Arrow into it.', say: '“AI reads the case first. It writes a summary and pulls in context, like who Kari is and what she normally does.”', note: 'The second place AI shows up. Here it helps the defender. It cuts noise and saves minutes.', term: ['AI', 'A helper inside the platform. It suggests. A human decides.'] },
    { title: 'A human decides', draw: 'A rounded box to the left of Case. Arrow into it.', say: '“An analyst reads the summary and decides it is real.”', note: 'Defendable staffs this 24/7 in its SOC, the Security Operations Centre.', term: ['PEOPLE', 'The only rounded box. Everything else on the page exists to make this person fast.'] },
    { title: 'Contain it', draw: 'A long arrow from the analyst back to Login.', say: '“Reset her password. Kill the attacker’s sessions. Isolate the laptop.”', note: '09:31. Seventeen minutes from click to contained. Speed is the product.', term: ['CIA', 'Confidentiality means the attacker reads nothing more. Integrity means nothing got changed. Availability means Kari is back at work by lunch.'] },
    { title: 'The lesson becomes code', draw: 'A box bottom left. Arrow from the analyst down and across.', say: '“The analyst learned something. That lesson becomes a new rule, written as code and saved in Git.”', note: 'Detection as code. Rules get reviewed, tested and versioned like any other software.', term: ['BUILD', 'How the platform itself gets made and changed.'] },
    { title: 'Every change, checked', draw: 'A box to the right of Git. Arrow across.', say: '“Every change runs through a pipeline. Tests, security scans, then deploy.”', note: 'The third place AI shows up. AI-written code goes through the same gates. More speed means the checks matter more.' },
    { title: 'Keys in a vault', draw: 'A box above Pipeline. Arrow up.', say: '“The platform needs keys to reach customer systems. Those keys live in a vault, never in Git.”', note: 'Least privilege. Each service gets only the keys it needs, and they rotate.' },
    { title: 'The servers are code too', draw: 'A box to the right of Pipeline. Arrow across.', say: '“Servers, networks and permissions are code too. Terraform builds them the same way every time.”', note: 'Plan shows the change. Apply makes it. The state file holds secrets, so it stays encrypted and remote.' },
    { title: 'Where it all runs', draw: 'A box to the right of Terraform. Arrow across, then a dashed line up.', say: '“All of it runs in the cloud, in containers, watched by the same kind of monitoring we sell.”', note: 'Defendable has to be defendable too. A security company’s own platform is a prime target.' },
    { title: 'Where I stand', draw: 'Shade every Platform and Build box.', say: '“Everything shaded is what a Software & Platform Engineer builds. The analysts use it every minute. The customer never sees it.”', note: 'The job ad lists integrations, automation, secure design, testing, deployment and monitoring. Those are the shaded boxes. Ask them which part of this map hurts most today.' },
    { title: 'One case of many', draw: 'Shrink the whole map from Part one into a single card. Stack copies behind it. Draw a rounded ring around the stack.', say: '“Kari’s phish is one case. The platform runs hundreds of cases a day, for many customers, through the same machinery.”', note: 'One improvement to the platform helps every case at once. That is the leverage of the engineering job.', term: ['ASSUME BREACH', 'Plan as if attackers are already inside. The platform exists because prevention alone fails sooner or later. Write it inside the ring.'] },
    { title: 'Automate the common cases', draw: 'A box below the stack, inside the ring. Arrow down.', say: '“Common cases get a playbook. The password reset and laptop isolation run on their own, and the analyst approves.”', note: 'SOAR stands for Security Orchestration, Automation and Response. The ad asks for automation that reduces manual work. This box is where it lives.', term: ['SOAR', 'A playbook engine. Step 12’s contain arrow, turned into code.'] },
    { title: 'Defendable around it', draw: 'A big ring around everything. A wide box at its floor, under the platform, with an arrow up.', say: '“The platform sits inside a company of about a hundred people. I sit at the floor, building for everyone above.”', note: 'Defendable was founded in 2020 when BDO Norway spun out its cyber team. Write the motto under the name. Perfect security is not attainable, becoming defendable is.' },
    { title: 'The other services', draw: 'Three boxes inside the ring. Red team on the left with an arrow into the platform. IR team on the right with an arrow out. Advisory below Red team.', say: '“The red team attacks customers on purpose and checks the platform caught it. Serious cases go out to incident response. Advisory helps customers prepare before anything happens.”', note: 'Every service touches the platform. Red team findings become new rules. IR needs the platform’s logs and timeline. Advisory reports draw on what the platform sees.' },
    { title: 'Who else is in the room', draw: 'The outermost ring. Attackers on top. A row along the bottom for Customers, Vendors, Threat intel and BDO. Two arrows up into Defendable.', say: '“Attackers sit outside and use AI too. Customers send in signals. Vendors supply the sensors and cloud. Intel feeds tell us what to look for.”', note: 'The most dangerous attackers are APTs, advanced persistent threats. They stay inside for months, so the platform watches for slow patterns as well as fast ones. BDO still offers Defendable’s services to its own clients through a cooperation agreement. Vendors matter to the job. Most integration work means connecting to their APIs.' },
    { title: 'The rules', draw: 'Three boxes down the left side.', say: '“Norway’s Digital Security Act came into force in October 2025. NIS2 is on its way through the EEA. NSM is the national authority behind both.”', note: 'The law pushes important companies to manage cyber risk and report incidents. Many of them cannot staff a 24/7 SOC themselves. That gap is Defendable’s market.', term: ['NSM', 'The Norwegian National Security Authority. It also publishes the basic principles for ICT security that customers measure against.'] },
    { title: 'The shared playbooks', draw: 'Three boxes down the right side. The finished map.', say: '“And everyone speaks a shared language. MITRE ATT&CK for detection rules. OWASP for code. NIST CSF for talking to management.”', note: 'Each standard plugs into Part one. ATT&CK shapes the rules in step 8. The OWASP Top 10 is what the pipeline scans for in step 14. The OWASP Top 10 for LLMs guards the AI in step 10, where the attacker’s own email could carry hidden instructions. NIST CSF’s six functions, Govern, Identify, Protect, Detect, Respond and Recover, frame the whole picture for a customer’s board.' },
  ],
  sayBack: [
    'An attacker sends Kari an AI-written invoice. It reaches her [Inbox], she clicks on her [Laptop], and her [Login] is stolen. Three sensors each catch a small clue. They are the [Mail filter], the [EDR agent] and the [Sign-in logs]. The [Collector] pulls all three in. The [SIEM] cleans and stores them. A [Detection rule] spots the pattern and opens one [Case]. [AI triage] summarises it, and a [SOC analyst] decides it is real. The analyst contains it in seventeen minutes. The lesson becomes a rule in [Git]. It passes through the [Pipeline], which pulls keys from the [Secrets vault]. [Terraform] builds the [Cloud] it all runs on. Everything except the customer, the attacker and the analyst is what I would build.',
    'Zoom out. Kari’s case is one of many running through the same [MDR platform], and [SOAR playbooks] handle the common ones. The platform sits inside [Defendable], beside [Red team], [IR team] and [Advisory], with [Platform engineering] at the floor. Around Defendable are [Attackers], [Customers], [Vendors], [Threat intel] feeds and [BDO]. Around all of it are the [Digital Security Act], [NIS2] and [NSM] on one side, and [MITRE ATT&CK], [OWASP] and [NIST CSF] on the other.',
    'AI appears three times. It helps the attacker in step 2, helps the defender in step 10, and speeds up the builders in step 14.',
  ],
}

export const STORIES: Record<string, Story> = { [ONE_PHISH.id]: ONE_PHISH }

export const labelOf = (story: Story, id: string): string =>
  story.boxes.find((b) => b.id === id)?.label || story.rings.find((r) => r.id === id)?.label || id

export const stepOf = (story: Story, id: string): number | null =>
  story.boxes.find((b) => b.id === id)?.s ?? story.rings.find((r) => r.id === id)?.s ?? null

export const partOf = (story: Story, id: string): 1 | 2 => story.boxes.find((b) => b.id === id)?.part ?? 2

export const ancestors = (story: Story, id: string): string[] => {
  const out: string[] = []
  let p = story.parent[id]
  while (p) { out.unshift(p); p = story.parent[p] }
  return out
}
