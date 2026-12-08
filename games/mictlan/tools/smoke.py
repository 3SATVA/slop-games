import asyncio, sys
from playwright.async_api import async_playwright
URL='http://127.0.0.1:18431/index.html'
async def main():
    errs=[]
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        pg=await b.new_page(viewport={'width':960,'height':540})
        pg.on('pageerror',lambda e: errs.append('pageerror: '+str(e)))
        pg.on('console',lambda m: errs.append('console.'+m.type+': '+m.text) if m.type in ('error','warning') else None)
        await pg.goto(URL); await pg.wait_for_timeout(1200)
        await pg.screenshot(path='/tmp/v2_title.png')
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        await pg.keyboard.down('ArrowRight'); await pg.wait_for_timeout(1500); await pg.keyboard.up('ArrowRight')
        await pg.screenshot(path='/tmp/v2_walk.png')
        print(await pg.evaluate('({x:MICTLAN.hero.x,y:MICTLAN.hero.y,s:MICTLAN.state})'))
        await pg.evaluate('MICTLAN.teleport(4000,-448)'); await pg.wait_for_timeout(800)
        await pg.screenshot(path='/tmp/v2_pyr.png')
        await b.close()
    print('ERRORS',errs)
asyncio.run(main())
