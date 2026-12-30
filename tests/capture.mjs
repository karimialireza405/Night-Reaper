import {play} from "./harness.mjs";
await play({width:1366,height:768,quality:2},async({page,step,shot})=>{
  const press=key=>page.keyboard.press(key);
  await shot("inferno");
  for(const name of ["negative","night","outpost"]){
    await press("v");await step();await shot(name);
  }
  await press('3');
  await page.mouse.click(787,284);
  await step(7);
  await shot("fireball");
  await press("v");await step();
  await shot("thermal-impact");
  await step(7);
  await shot("collapse");
});
