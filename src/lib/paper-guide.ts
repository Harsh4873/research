import type { ListBlock, ParsedDoc } from '../model';
import { ADDED_NOTES_HEADING } from './paper-set';
import { splitSentences } from './paper-skim';
import { skipFromSkim } from './section-split';

export interface GuidePassage {
  id: string;
  section: string;
  text: string;
}

function listParagraphs(list: ListBlock): string[] {
  return list.items.flatMap((item) => [item.text, ...(item.children ? listParagraphs(item.children) : [])]);
}

function passageChunks(paragraph: string): string[] {
  const chunks: string[] = [];
  let chunk = '';
  for (const sentence of splitSentences(paragraph)) {
    // Long unpunctuated runs also occur in OCR and languages without word spaces.
    if (sentence.length > 1000) {
      if (chunk) chunks.push(chunk);
      chunk = '';
      let rest = sentence;
      while (rest.length > 1000) {
        const space = rest.lastIndexOf(' ', 1000);
        const end = space > 500 ? space : 1000;
        chunks.push(rest.slice(0, end));
        rest = rest.slice(end).trimStart();
      }
      chunk = rest;
      continue;
    }
    if (chunk && chunk.length + sentence.length > 520) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk = chunk ? `${chunk} ${sentence}` : sentence;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

/** Use article prose only. Saved annotations may themselves contain headings at any depth. */
export function guidePassages(doc: ParsedDoc): GuidePassage[] {
  const passages: GuidePassage[] = [];
  const headings: { depth: number; title: string }[] = [];
  const notesTitle = ADDED_NOTES_HEADING.slice(3).toLowerCase();

  for (const block of doc.blocks) {
    if (block.type === 'heading') {
      if (block.depth === 2 && block.text.toLowerCase() === notesTitle) break;
      while (headings.length && headings[headings.length - 1].depth >= block.depth) headings.pop();
      if (block.depth !== 1 || block.text !== doc.title) headings.push({ depth: block.depth, title: block.text });
      continue;
    }
    if (headings.some(({ title }) => skipFromSkim(title))) continue;

    // Importers put the citation and abstract-availability notice in blockquotes.
    const paragraphs = block.type === 'para' ? [block.text] : block.type === 'list' ? listParagraphs(block) : [];
    const section = headings.map(({ title }) => title).join(' › ') || 'Article';
    for (const paragraph of paragraphs) {
      if (/^(?:keywords?\s*:|this paper is indexed under\b|only the first \d+ pages of this\b)/i.test(paragraph)) continue;
      for (const text of passageChunks(paragraph)) {
        passages.push({ id: `passage-${passages.length + 1}`, section, text });
      }
    }
  }
  return passages;
}

// Phrase-level substitutions keep quantities, comparisons, uncertainty and negation in place.
const EVERYDAY_WORDING: [RegExp, string][] = [
  [/\bwas conducted in order to\b/gi, 'was done to'],
  [/\bin order to\b/gi, 'to'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\bprior to\b/gi, 'before'],
  [/\bsubsequent to\b/gi, 'after'],
  [/\bwith respect to\b/gi, 'regarding'],
  [/\bin comparison (?:to|with)\b/gi, 'compared with'],
  [/\bin the absence of\b/gi, 'without'],
  [/\bapproximately\b/gi, 'about'],
  [/\butili[sz]ation of\b/gi, 'use of'],
  [/\butili[sz]ed\b/gi, 'used'],
  [/\butili[sz]ing\b/gi, 'using'],
  [/\butili[sz]es\b/gi, 'uses'],
  [/\butili[sz]e\b/gi, 'use'],
  [/\bexhibited\b/gi, 'showed'],
  [/\bsought to determine whether\b/gi, 'wanted to find out whether'],
  [/\binvestigated whether\b/gi, 'looked into whether'],
  [/\bassess the extent to which\b/gi, 'measure how much'],
  [/\bassociated with\b/gi, 'linked to'],
  [/\bstatistically significant association\b/gi, 'statistically significant link'],
  [/\bfor the duration of\b/gi, 'throughout'],
  [/\bprimary endpoint\b/gi, 'main outcome measured'],
  [/\bprimary endpoints\b/gi, 'main outcomes measured'],
  [/\bbaseline measurements\b/gi, 'measurements at the start'],
  [/\bat baseline\b/gi, 'at the start'],
  [/\badverse events\b/gi, 'unwanted health events'],
  [/\badverse event\b/gi, 'unwanted health event'],
  [/\bintervention arm\b/gi, 'group receiving the intervention'],
  [/\btreatment arm\b/gi, 'treatment group'],
  [/\bcontrol arm\b/gi, 'comparison group'],
  [/\bassigned at random\b/gi, 'assigned by chance'],
  [/\brandomly assigned\b/gi, 'assigned by chance'],
  [/\bfurther investigation is warranted\b/gi, 'this needs more study'],
];

export function plainEnglish(text: string): string {
  let reading = text;
  for (const [pattern, replacement] of EVERYDAY_WORDING) {
    reading = reading.replace(pattern, (match: string) =>
      /^[A-Z]/.test(match) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement,
    );
  }
  return reading;
}

interface EvidenceIntent {
  question: RegExp;
  heading: RegExp;
  evidence: RegExp;
  needsTextMatch?: boolean;
}

const INTENTS: EvidenceIntent[] = [
  {
    question: /\b(?:limitations?|weakness(?:es)?|caveats?|drawbacks?)\b/i,
    heading: /\blimitations?\b/i,
    evidence: /\b(?:limitations?|limited by|did not measure|cannot rule out|underpowered|small sample|selection bias|generalizability)\b/i,
  },
  {
    question: /\b(?:sample size|how many (?:participants?|patients?|people|subjects?|students?|adults?|samples?))\b/i,
    needsTextMatch: true,
    heading: /\b(?:methods?|participants?|recruitment|study population)\b/i,
    evidence: /\b(?:\d[\d,]*\s+(?:participants?|patients?|subjects?|people|students?|adults?|samples?)|(?:enrolled|included|recruited)\s+\d|n\s*=\s*\d)/i,
  },
  {
    question: /\b(?:results?|findings?|find|found|conclusions?|conclude|outcomes?)\b/i,
    heading: /\b(?:results?|findings?|conclusions?)\b/i,
    evidence: /\b(?:we (?:found|observed)|results? (?:show|suggest)|increased|decreased)\b/i,
  },
  {
    question: /\b(?:methods?|design|how was (?:this|the) study (?:conducted|designed)|what did they do)\b/i,
    heading: /\b(?:methods?|design|experimental procedures)\b/i,
    evidence: /\b(?:we measured|randomized|compared|collected|recruited|we assessed)\b/i,
  },
  {
    question: /\b(?:purpose|aims?|objectives?|hypothesi[sz]e|hypothesis|research question|trying to (?:learn|answer|test))\b/i,
    heading: /\b(?:objectives?|aims?|purpose)\b/i,
    evidence: /\b(?:aim(?:ed)? to|sought to|purpose|objective|we asked|investigated whether|tested whether|hypothesi[sz]ed)\b/i,
  },
];

const QUERY_FILLER = new Set(
  'a an the of by as and or in on into this that their they them it its is are was were be been did do does had have has how what why who which where when any can could would should tell me about from for with to at there us we paper article authors researchers research study studies main key report reported say says much many please'.split(' '),
);

function terms(text: string): string[] {
  // Match singular/plural clinical terms without allowing arbitrary substring hits.
  return [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => !QUERY_FILLER.has(word))
    .map((word) => word.length > 4 && /[^siu]s$/.test(word) ? word.slice(0, -1) : word))];
}

/** Rank source passages. A generic section match cannot answer a specific, unrelated question. */
export function findEvidence(passages: readonly GuidePassage[], question: string): GuidePassage[] {
  const intent = INTENTS.find((candidate) => candidate.question.test(question));
  const wanted = terms(intent ? question.replace(intent.question, ' ') : question);
  if (!wanted.length && !intent) return [];
  const ranked = passages.map((passage) => {
    const words = new Set(terms(`${passage.section} ${passage.text}`));
    const matches = wanted.filter((word) => words.has(word)).length;
    if (matches < Math.ceil(wanted.length * 0.6)) return { passage, score: 0 };
    const sectionMatch = intent?.heading.test(passage.section) ?? false;
    const wordingMatch = intent?.evidence.test(passage.text) ?? false;
    if (intent && !wordingMatch && (intent.needsTextMatch || !sectionMatch)) return { passage, score: 0 };
    return { passage, score: matches * 4 + Number(sectionMatch) * 2 + Number(wordingMatch) * 3 };
  });
  return ranked.filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((item) => item.passage);
}
