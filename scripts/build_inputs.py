# Freeze benchmark inputs: cap each generated text at 240 words on a sentence boundary
# (free tiers of Undetectable AI and WriteHuman cap requests at 250 words).
import json,glob,re,hashlib
out=[]
for f in sorted(glob.glob('inputs/raw/*.json')):
    d=json.load(open(f)); t=re.sub(r'\n{2,}','\n\n',d['text'].strip())
    acc=[];n=0
    for s in re.split(r'(?<=[.!?])\s+',t):
        w=len(s.split())
        if n+w>240: break
        acc.append(s); n+=w
    txt=t[:t.find(acc[-1])+len(acc[-1])]
    out.append({"id":d['id'],"genre":d['genre'],"prompt":d['prompt'],"generator":"ChatGPT (chatgpt.com, logged out, free)","generated_at":d['at'],"words":len(txt.split()),"text":txt,"sha256":hashlib.sha256(txt.encode()).hexdigest()})
json.dump(out,open('inputs/inputs.json','w'),indent=1)
print(len(out),'inputs; words min/max',min(o['words'] for o in out),max(o['words'] for o in out))
