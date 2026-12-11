/**
 * The paper's study design at a glance, and a one-file synthesis to keep.
 *
 * Deterministic like the rest of Skim: every signal is a pattern with its
 * evidence sentence, so the reader can check where a label came from.
 */

import type { PaperBrief, SkimSection } from './paper-skim';
import { splitSentences } from './paper-skim';

export interface GlanceItem {
  label: string;
  /** How many times the paper mentions it. */
  count: number;
  /** The first sentence that mentions it. */
  evidence: string;
}

export interface StudyGlance {
  design: GlanceItem[];
  samples: GlanceItem[];
  organisms: GlanceItem[];
  methods: GlanceItem[];
  stats: GlanceItem[];
}

const DESIGNS: Array<[string, RegExp]> = [
  ['Meta-analysis', /\bmeta-?analys[ie]s\b/i],
  ['Systematic review', /\bsystematic (?:literature )?review\b/i],
  ['Randomized trial', /\brandomi[sz]ed(?:,)? (?:controlled |clinical |placebo-controlled |double-blind )*trial\b|\bRCT\b/],
  ['Cohort study', /\b(?:prospective|retrospective|longitudinal|population-based)?\s*cohort (?:study|studies|of)\b/i],
  ['Case-control study', /\bcase[- ]control\b/i],
  ['Cross-sectional study', /\bcross[- ]sectional\b/i],
  ['Animal model', /\b(?:mice|mouse model|murine|rats?|zebrafish|guinea pigs?|macaques?|in vivo)\b/i],
  ['In vitro / cell culture', /\b(?:in vitro|cell lines?|cultured cells|macrophages?|organoids?)\b/i],
  ['Genetic screen', /\b(?:Tn-?seq|transposon (?:mutagenesis|insertion|library)|CRISPRi? screen|genetic screen|knockout library)\b/i],
  ['Genomic / sequencing study', /\b(?:whole[- ]genome sequencing|WGS|RNA-?seq|transcriptom\w+|metagenom\w+|genome assembl\w+|16S rRNA)\b/],
  ['Computational / modeling', /\b(?:simulat\w+|computational model\w*|mathematical model\w*|molecular dynamics|machine learning|deep learning|neural network)\b/i],
  ['Database / resource paper', /\b(?:database|web server|resource|repository) (?:that|which|is|provides|contains)\b/i],
];

const METHODS: Array<[string, RegExp]> = [
  ['RNA-seq', /\bRNA-?seq\b/i],
  ['ChIP-seq', /\bChIP-?seq\b/i],
  ['Tn-seq', /\bTn-?seq\b|\btransposon sequencing\b/i],
  ['CRISPR / CRISPRi', /\bCRISPR\w*\b/],
  ['qPCR / RT-qPCR', /\b(?:q|RT-q|qRT-)PCR\b|\breal-time PCR\b/i],
  ['PCR', /\bPCR\b/],
  ['Whole-genome sequencing', /\bwhole[- ]genome sequencing\b|\bWGS\b/],
  ['16S rRNA sequencing', /\b16S rRNA\b/],
  ['Mass spectrometry', /\bmass spectrometr\w+|\bLC-MS\b|\bMS\/MS\b|\bproteomic\w*\b/i],
  ['Western blot', /\bwestern blot\w*\b|\bimmunoblot\w*\b/i],
  ['Flow cytometry', /\bflow cytometr\w+|\bFACS\b/i],
  ['Microscopy', /\b(?:confocal|fluorescence|electron|time-lapse|light) microscop\w+|\bcryo-?EM\b/i],
  ['ELISA', /\bELISA\b/],
  ['MIC / drug susceptibility', /\bminimum inhibitory concentration|\bMICs?\b|\bdrug susceptibility\b/],
  ['Gene knockout / deletion', /\bknock-?out\b|\bdeletion mutants?\b|\bΔ[a-z]{3}\w*/i],
  ['Microarray', /\bmicroarray\w*\b/i],
  ['Structural biology', /\bcrystal structure\b|\bX-ray crystallograph\w+|\bNMR spectroscop\w+/i],
  ['Docking', /\bmolecular docking\b|\bdocking\b/i],
  ['Phylogenetics', /\bphylogen\w+\b/i],
  ['BLAST / sequence search', /\bBLAST\w*\b/],
  ['Survey / questionnaire', /\bquestionnaire\w*\b|(?<!genome |sequence |sequencing |shotgun )\bsurvey(?:ed|s)?\b(?!\s+(?:of\s+)?(?:the\s+)?sequence)/i],
];

const STATS: Array<[string, RegExp]> = [
  ['Logistic regression', /\blogistic regression\b/i],
  ['Linear regression', /\blinear (?:regression|mixed(?:-effects)? model)\b/i],
  ['Cox model', /\bCox (?:proportional hazards?|regression|model)\b/i],
  ['Kaplan–Meier', /\bKaplan[-–]Meier\b/i],
  ['t-test', /\bt[- ]tests?\b/i],
  ['ANOVA', /\bANOVA\b/],
  ['Chi-square / Fisher', /\bchi[- ]square\w*\b|\bχ2\b|\bFisher'?s exact\b/i],
  ['Mann–Whitney / Wilcoxon', /\bMann[-–]Whitney\b|\bWilcoxon\b/i],
  ['Correlation', /\b(?:Pearson|Spearman)\b/],
  ['Multiple-testing correction', /\b(?:FDR|false discovery rate|Bonferroni|Benjamini)\b/i],
  ['Bayesian analysis', /\bBayesian\b/],
];

/** Genera a reader of life-science papers meets most. Binomials are matched as written or abbreviated. */
const GENERA = [
  'Mycobacterium', 'Escherichia', 'Staphylococcus', 'Streptococcus', 'Pseudomonas', 'Salmonella', 'Klebsiella',
  'Acinetobacter', 'Bacillus', 'Clostridioides', 'Clostridium', 'Listeria', 'Vibrio', 'Helicobacter', 'Enterococcus',
  'Saccharomyces', 'Candida', 'Aspergillus', 'Plasmodium', 'Toxoplasma', 'Trypanosoma', 'Leishmania', 'Caenorhabditis',
  'Drosophila', 'Danio', 'Xenopus', 'Mus', 'Rattus', 'Homo', 'Arabidopsis', 'Zea', 'Oryza', 'Bacteroides', 'Lactobacillus',
];
const COMMON_ORGANISMS: Array<[string, RegExp]> = [
  ['Mice', /\bmice\b|\bmurine\b/i],
  ['Rats', /\brats?\b/i],
  ['Zebrafish', /\bzebrafish\b/i],
  ['Humans / patients', /\bpatients\b|\bparticipants\b|\bhuman subjects\b|\bvolunteers\b/i],
  ['SARS-CoV-2', /\bSARS-CoV-2\b|\bCOVID-19\b/],
  ['HIV', /\bHIV(?:-1|-2)?\b/],
];

const SAMPLE_RE =
  /\b(?:[nN]\s*=\s*(\d[\d,]*)|(\d[\d,]{0,9})\s+(patients|participants|subjects|individuals|children|adults|women|men|mice|rats|animals|isolates|strains|genomes|samples|cases|controls|cells|families|households|respondents|clinical isolates))\b/g;

function add(map: Map<string, GlanceItem>, label: string, sentence: string) {
  const current = map.get(label);
  if (current) current.count += 1;
  else map.set(label, { label, count: 1, evidence: sentence });
}

function ranked(map: Map<string, GlanceItem>, limit: number): GlanceItem[] {
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, limit);
}

/** Text from the parts of a paper that describe the work, not its bibliography. */
export function studyAtAGlance(sections: ReadonlyArray<{ title: string; text: string }>): StudyGlance {
  const design = new Map<string, GlanceItem>();
  const samples = new Map<string, GlanceItem>();
  const organisms = new Map<string, GlanceItem>();
  const methods = new Map<string, GlanceItem>();
  const stats = new Map<string, GlanceItem>();
  const binomial = new RegExp(String.raw`\b(${GENERA.join('|')})\s+([a-z]{3,})\b|\b([A-Z])\.\s([a-z]{4,})\b`, 'g');
  const seenGenusLetter = new Set<string>();

  for (const section of sections) {
    if (/^(?:references?|bibliography|acknowledg|funding|author contributions|conflicts?|competing)/i.test(section.title)) continue;
    // Species names run over sentence breaks ("M. tuberculosis"), so read them from the whole section.
    for (const match of section.text.matchAll(binomial)) {
      const at = match.index ?? 0;
      const evidence = section.text.slice(Math.max(0, at - 60), at + 120).replace(/\s+/g, ' ').trim();
      if (match[1]) {
        if (['sp', 'spp', 'and', 'the', 'strain', 'strains', 'species'].includes(match[2])) continue;
        seenGenusLetter.add(match[1][0]);
        add(organisms, `${match[1]} ${match[2]}`, evidence);
      } else if (match[3] && seenGenusLetter.has(match[3])) {
        // "M. tuberculosis" after "Mycobacterium tuberculosis" has been named.
        const full = [...organisms.keys()].find((key) => key[0] === match[3] && key.endsWith(` ${match[4]}`));
        if (full) add(organisms, full, evidence);
      }
    }
    for (const sentence of splitSentences(section.text)) {
      for (const [label, re] of DESIGNS) if (re.test(sentence)) add(design, label, sentence);
      for (const [label, re] of METHODS) if (re.test(sentence)) add(methods, label, sentence);
      for (const [label, re] of STATS) if (re.test(sentence)) add(stats, label, sentence);
      for (const [label, re] of COMMON_ORGANISMS) if (re.test(sentence)) add(organisms, label, sentence);

      for (const match of sentence.matchAll(SAMPLE_RE)) {
        const number = (match[1] ?? match[2] ?? '').replace(/,$/, '');
        const unit = match[3] ? ` ${match[3].toLowerCase()}` : '';
        if (!number || Number(number.replace(/,/g, '')) < 2) continue;
        // Years read as counts ("in 2012 patients") are not sample sizes.
        if (!match[1] && /^(?:19|20)\d{2}$/.test(number)) continue;
        add(samples, match[1] ? `n = ${number}` : `${number}${unit}`, sentence);
      }
    }
  }

  return {
    design: ranked(design, 4),
    samples: ranked(samples, 6),
    organisms: ranked(organisms, 6),
    methods: ranked(methods, 8),
    stats: ranked(stats, 6),
  };
}

export function glanceIsEmpty(glance: StudyGlance): boolean {
  return Object.values(glance).every((items: GlanceItem[]) => items.length === 0);
}

export interface SynthesisInput {
  title: string;
  citation?: string;
  link?: string;
  brief: PaperBrief;
  glance: StudyGlance;
  claims: string[];
  numbers: Array<{ value: string; text: string }>;
  sections: SkimSection[];
  figures: Array<{ label: string; caption: string; image?: string }>;
}

function bullet(items: string[]): string {
  return items.map((item) => `- ${item.replace(/\s+/g, ' ').trim()}`).join('\n');
}

/** One Markdown file with everything Skim found, in reading order. */
export function synthesisMarkdown(input: SynthesisInput): string {
  const out: string[] = [`# ${input.title}`];
  if (input.citation) out.push(input.citation);
  if (input.link) out.push(input.link);

  const { brief } = input;
  const slots: Array<[string, string]> = [
    ['Asked', brief.asked],
    ['Did', brief.did],
    ['Found', brief.found],
    ['Watch for', brief.caveat],
  ];
  if (brief.verdict || slots.some(([, value]) => value)) {
    out.push('## The paper in one pass');
    if (brief.verdict) out.push(`> ${brief.verdict}`);
    out.push(bullet(slots.filter(([, value]) => value).map(([label, value]) => `**${label}:** ${value}`)));
  }

  const glanceRows: Array<[string, GlanceItem[]]> = [
    ['Design', input.glance.design],
    ['Sample', input.glance.samples],
    ['Organisms', input.glance.organisms],
    ['Methods', input.glance.methods],
    ['Statistics', input.glance.stats],
  ];
  if (glanceRows.some(([, items]) => items.length > 0)) {
    out.push('## Study at a glance');
    out.push(
      bullet(
        glanceRows
          .filter(([, items]) => items.length > 0)
          .map(([label, items]) => `**${label}:** ${items.map((item) => item.label).join(', ')}`),
      ),
    );
  }

  if (input.claims.length > 0) {
    out.push('## Headline claims');
    out.push(bullet(input.claims));
  }

  if (input.numbers.length > 0) {
    out.push('## Key numbers');
    out.push(bullet(input.numbers.map((item) => `**${item.value}** — ${item.text}`)));
  }

  if (input.figures.length > 0) {
    out.push('## Figures');
    out.push(
      bullet(input.figures.map((figure) => `**${figure.label}.** ${figure.caption || 'No caption.'}${figure.image ? ` (${figure.image})` : ''}`)),
    );
  }

  const gists = input.sections.filter((section) => section.gist);
  if (gists.length > 0) {
    out.push('## Section by section');
    for (const section of gists) out.push(`### ${section.title}\n\n${section.gist}`);
  }

  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
