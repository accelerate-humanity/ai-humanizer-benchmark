"""Meaning-preservation metric for the humanizer benchmark. Open models, CPU, deterministic.

For each (input, output) pair:
  similarity   cosine similarity of whole-text embeddings (sentence-transformers/all-mpnet-base-v2)
  coverage     share of INPUT sentences whose content is entailed by the OUTPUT:
               for each input sentence, take the max NLI entailment probability over every
               window of 1-3 consecutive output sentences (premise = window, hypothesis = input sentence);
               a sentence counts as kept when that max >= 0.5. Model: cross-encoder/nli-deberta-v3-base.
  added        share of OUTPUT sentences not entailed by any 1-3 sentence window of the INPUT
               (new claims the tool introduced).
usage: python meaning.py pairs.jsonl out.jsonl      pairs lines: {"key":..., "input":..., "output":...}
"""
import sys, json, re
import numpy as np
from sentence_transformers import SentenceTransformer, CrossEncoder

EMB = 'sentence-transformers/all-mpnet-base-v2'
NLI = 'cross-encoder/nli-deberta-v3-base'   # labels: contradiction, entailment, neutral
THRESH = 0.5

def sents(t):
    t = re.sub(r'\s+', ' ', t.strip())
    return [s for s in re.split(r'(?<=[.!?])\s+(?=[A-Z"“(\'])', t) if len(s.split()) >= 3]

def windows(ss, k=3):
    return [' '.join(ss[i:i + w]) for w in range(1, k + 1) for i in range(0, max(1, len(ss) - w + 1))]

def softmax(x):
    e = np.exp(x - x.max(-1, keepdims=True)); return e / e.sum(-1, keepdims=True)

def entail_max(nli, hyps, prem_texts):
    pairs = [(p, h) for h in hyps for p in prem_texts]
    if not pairs: return []
    probs = softmax(np.array(nli.predict(pairs, batch_size=32)))[:, 1]
    return probs.reshape(len(hyps), len(prem_texts)).max(1).tolist()

def main(inp, outp):
    emb = SentenceTransformer(EMB, device='cpu'); nli = CrossEncoder(NLI, device='cpu')
    done = set()
    try: done = {json.loads(l)['key'] for l in open(outp)}
    except FileNotFoundError: pass
    with open(outp, 'a') as fo:
        for line in open(inp):
            r = json.loads(line)
            if r['key'] in done: continue
            a, b = r['input'], (r.get('output') or '').strip()
            if not b:
                rec = {'key': r['key'], 'similarity': None, 'coverage': None, 'added': None, 'note': 'no output'}
            else:
                va, vb = emb.encode([a, b], normalize_embeddings=True)
                sa, sb = sents(a), sents(b)
                kept = entail_max(nli, sa, windows(sb))
                back = entail_max(nli, sb, windows(sa))
                rec = {'key': r['key'], 'similarity': round(float(va @ vb), 4),
                       'coverage': round(sum(p >= THRESH for p in kept) / max(1, len(kept)), 4),
                       'added': round(sum(p < THRESH for p in back) / max(1, len(back)), 4),
                       'input_sentences': len(sa), 'output_sentences': len(sb),
                       'per_sentence_kept': [round(p, 3) for p in kept]}
            fo.write(json.dumps(rec) + '\n'); fo.flush()
            print(r['key'], rec.get('similarity'), rec.get('coverage'), rec.get('added'), flush=True)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
