import sys, json, subprocess, time, os
from playwright.sync_api import sync_playwright
PORT='4391'
srv=subprocess.Popen(['node','serve.mjs'],env={**os.environ,'PORT':PORT},stdout=subprocess.DEVNULL)
time.sleep(1)
try:
    with sync_playwright() as p:
        for kind in sys.argv[1:]:
            b = p.webkit.launch(headless=True) if kind=='webkit' else p.chromium.launch(channel='chrome',headless=True,args=['--enable-gpu','--mute-audio'])
            for size,dpr,touch in (((1440,900),2,False),((430,932),3,True)):
                c=b.new_context(viewport={'width':size[0],'height':size[1]},device_scale_factor=dpr,has_touch=touch,is_mobile=touch)
                pg=c.new_page(); t=time.time(); pg.goto(f'http://127.0.0.1:{PORT}/?seed=7')
                try: pg.wait_for_function("window.__game?.state==='ready'",timeout=60000)
                except Exception as e: print(kind,size,'no ready',e); continue
                load=round(time.time()-t,2)
                pg.evaluate("document.getElementById('play').click()"); 
                gl=pg.evaluate("(()=>{const g=document.createElement('canvas').getContext('webgl2');const e=g.getExtension('WEBGL_debug_renderer_info');return e&&g.getParameter(e.UNMASKED_RENDERER_WEBGL)})()")
                pg.keyboard.down('KeyW'); pg.wait_for_timeout(15000); f=pg.evaluate('window.__game.frame'); st=pg.evaluate('[window.__game.state,window.__game.hero.z]')
                print(kind,size,dpr,'load',load,gl,st,json.dumps(f),flush=True); pg.screenshot(path=f'/tmp/b-{kind}-{size[0]}.png'); c.close()
            b.close()
finally: srv.terminate()
