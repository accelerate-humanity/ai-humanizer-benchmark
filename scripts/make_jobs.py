# Build detector job list from inputs (raw) + every tool output present. usage: python make_jobs.py out.jsonl [tool ...]
import json,glob,sys,os
out,tools=sys.argv[1],sys.argv[2:]
with open(out,'w') as f:
    if not tools or 'raw' in tools:
        for o in json.load(open('inputs/inputs.json')): f.write(json.dumps({'key':'raw__'+o['id'],'text':o['text']})+'\n')
    for p in sorted(glob.glob('outputs/*/*.json')):
        tool=p.split('/')[1]
        if tools and tool not in tools: continue
        if tool.startswith('_') or os.path.basename(p) in ('accounts.json', 'meta.json'): continue
        d=json.load(open(p)); t=(d.get('text') or '').strip()
        if t and not d.get('error'): f.write(json.dumps({'key':f"{tool}__{d['id']}",'text':t})+'\n')
print(sum(1 for _ in open(out)),'jobs')
