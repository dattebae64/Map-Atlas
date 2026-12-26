import {registerConverter} from "./converter-settings.mjs";

Hooks.once("init",()=>{
  if(!game.modules.get("map-atlas")?.active || !game.settings.menus?.has("map-atlas.converter"))
    registerConverter("vtt-media-converter");
});
