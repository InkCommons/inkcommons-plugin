import { mathVocabularyLabels, MATH_VOCABULARY_V2, type MathRelation } from '@inkcommons/core';
import { layoutTree, LIMITS, type Node, type Row, type Scripts } from './layout';

/** Namespace of the `math` element. */
export const MATHML_NAMESPACE = 'http://www.w3.org/1998/Math/MathML';

const pairs = (list: string) => { const words = list.split(' '); return words.flatMap((w, i) => i % 2 ? [] : [[w, words[i + 1]] as const]); };
// Unicode text of the symbols of vocabularies v1 and v2 whose text is not their label
// (crates/math/src/vocabulary.rs). Function names drop their backslash.
const GREEK = pairs('\\alpha α \\beta β \\gamma γ \\delta δ \\epsilon ε \\theta θ \\lambda λ \\mu μ \\pi π \\rho ρ \\sigma σ \\tau τ \\phi φ \\omega ω \\Delta Δ \\Sigma Σ \\Pi Π \\Omega Ω '
  + '\\zeta ζ \\eta η \\iota ι \\kappa κ \\nu ν \\xi ξ \\upsilon υ \\chi χ \\psi ψ \\vartheta ϑ \\varpi ϖ \\varrho ϱ \\varsigma ς \\Gamma Γ \\Theta Θ \\Lambda Λ \\Xi Ξ \\Upsilon Υ \\Phi Φ \\Psi Ψ');
const SETS = pairs('\\mathbb{N} ℕ \\mathbb{Z} ℤ \\mathbb{D} 𝔻 \\mathbb{Q} ℚ \\mathbb{R} ℝ \\mathbb{C} ℂ');
const OTHER = pairs('- − \\pm ± \\times × \\div ÷ \\cdot · \' ′ \\neq ≠ \\leq ≤ \\geq ≥ \\approx ≈ \\to → \\{ { \\} } \\sqrt √ \\sum ∑ \\prod ∏ \\int ∫ \\lim lim \\infty ∞ '
  + '\\overrightarrow → \\overleftarrow ← \\lVert ‖ \\rVert ‖ \\wedge ∧ \\perp ⊥ \\imath ı \\jmath ȷ \\Rightarrow ⇒ \\Leftarrow ⇐ \\Leftrightarrow ⇔ \\leftarrow ← \\leftrightarrow ↔ '
  + '\\exists ∃ \\nexists ∄ \\forall ∀ \\neg ¬ \\in ∈ \\notin ∉ \\ni ∋ \\not\\ni ∌ \\cup ∪ \\cap ∩ \\subset ⊂ \\subseteq ⊆ \\complement ∁ \\overline ‾ \\underline _ '
  + '\\partial ∂ \\iint ∬ \\ell ℓ');
const FUNCTIONS = ['\\sin', '\\cos', '\\tan', '\\log', '\\ln', '\\exp', '\\arcsin', '\\arccos', '\\arctan', '\\arg'];
const TEXT = new Map<string, string>([...GREEK, ...SETS, ...OTHER, ...FUNCTIONS.map(f => [f, f.slice(1)] as const)]);
/** Identifiers besides digits and Latin letters: Greek letters, function names, number sets and these. */
const IDENTIFIERS = new Set([...GREEK, ...SETS].map(([label]) => label).concat(FUNCTIONS, ['\\imath', '\\jmath', '\\ell', '\\lim', '\\infty', '\\partial']));
let known: ReadonlySet<string> | undefined;

class Invalid extends Error {}

/**
 * Presentation MathML of a maths label graph, following `LabelGraph::mathml` of InkCommons
 * Recognition (crates/math/src/mathml.rs) and the maths result specification: one `math` element
 * without white space, every element that stands for a symbol carrying `data-symbol` with its
 * index. Returns null for a graph that is not a valid layout, whose symbols are not in reading
 * order (so that `data-symbol` would not name the symbol) or that has a label outside the known
 * vocabularies.
 */
export function canonicalMathml(labels: readonly string[], relations: readonly MathRelation[]): string | null {
  const tree = layoutTree(labels, relations);
  if (!tree) return null;
  try { return `<math xmlns="${MATHML_NAMESPACE}">${write(tree)}</math>`; }
  catch (error) { if (error instanceof Invalid) return null; throw error; }
}

function write(tree: Row): string {
  let next = 0;
  // Symbols are numbered in reading order, which must be the order of the graph.
  const take = (node: Node) => { if (node.index !== next) throw new Invalid(); return next++; };
  const elements = (row: Row) => row.map(node).join('');
  const argument = (row: Row) => row.length === 1 ? node(row[0]) : `<mrow>${elements(row)}</mrow>`;
  // Reading order is sub, then sup.
  const attach = (base: string, scripts: Scripts, limits: boolean) => {
    const sub = scripts.sub && argument(scripts.sub), sup = scripts.sup && argument(scripts.sup);
    const tag = sub && sup ? (limits ? 'munderover' : 'msubsup') : sub ? (limits ? 'munder' : 'msub') : sup ? (limits ? 'mover' : 'msup') : '';
    return tag ? `<${tag}>${base}${sub ?? ''}${sup ?? ''}</${tag}>` : base;
  };
  function node(n: Node): string {
    if (n.kind === 'symbol') { const base = token(n.label, take(n)); return attach(base, n.scripts, LIMITS.has(n.label)); }
    const index = take(n);
    if (n.kind === 'fraction') { const numerator = argument(n.numerator); return `<mfrac data-symbol="${index}">${numerator}${argument(n.denominator)}</mfrac>`; }
    if (n.kind === 'root') {
      if (!n.root) return attach(`<msqrt data-symbol="${index}">${elements(n.radicand)}</msqrt>`, n.scripts, false);
      // Reading order puts the index first, MathML the radicand.
      const root = argument(n.root);
      return attach(`<mroot data-symbol="${index}">${argument(n.radicand)}${root}</mroot>`, n.scripts, false);
    }
    // Reading order puts the decoration first, MathML the group.
    const mark = token(n.decoration, index), body = argument(n.body);
    return attach(n.decoration === '\\underline' ? `<munder accentunder="true">${body}${mark}</munder>` : `<mover accent="true">${body}${mark}</mover>`, n.scripts, false);
  }
  return elements(tree);
}

function token(label: string, index: number): string {
  known ??= new Set(mathVocabularyLabels(MATH_VOCABULARY_V2));
  if (!known.has(label)) throw new Invalid();
  const element = /^[0-9]$/.test(label) ? 'mn' : /^[A-Za-z]$/.test(label) || IDENTIFIERS.has(label) ? 'mi' : 'mo';
  const text = (TEXT.get(label) ?? label).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<${element} data-symbol="${index}">${text}</${element}>`;
}
