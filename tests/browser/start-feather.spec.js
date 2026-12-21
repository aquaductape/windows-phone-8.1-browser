import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';

const native=JSON.parse(readFileSync(new URL('../fixtures/start-feather-native.json',import.meta.url)));
for(const sample of native.samples){
  test(`runtime Start feather matches fresh native ${sample.tile} at source frame${sample.sourceFrame}`,async({page})=>{
    await boot(page,`/?inspect=start-native&kind=music&time=${sample.runtimeTimeMs}`);
    const tile=page.locator(`.native-start-${sample.tile}`);
    await expect(tile).not.toHaveCSS('transform','none');
    const box=await tile.boundingBox();
    const actual=[box.x,box.y,box.x+box.width,box.y+box.height];
    for(let i=0;i<4;i++)expect(Math.abs(actual[i]-sample.bounds[i])).toBeLessThanOrEqual(sample.tolerance);
  });
}

test('the runtime selected tile remains visible after every ordinary tile has exited',async({page})=>{
  // This uses the production motion path, rather than historical DEV-only tracks.
  await boot(page,'/?inspect=start-native&kind=browser&time=510');
  await expect(page.locator('.native-start-browser')).toHaveCSS('opacity','1');
  for(const name of ['phone','messages','mail','store','people','music','games','office','onenote','calendar','kidcorner','photos']){
    await expect(page.locator(`.native-start-${name}`)).toHaveCSS('opacity','0');
  }
});
