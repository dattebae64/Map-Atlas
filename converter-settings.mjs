export function registerConverter(id) {
  class Converter extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS={
      id:"vtt-media-converter",
      window:{title:"Конвертер медиа"},
      position:{width:610,height:"auto"}
    };
    async _renderHTML() {
      if(!game.user.isGM) throw Error("Только для ведущего.");
      if(this.panel) return this.panel;
      const {makeConverter}=await import("./converter-ui.mjs");
      const route=new URL(foundry.utils.getRoute("modules"),location.href).pathname.slice(0,-7);
      this.panel=makeConverter({world:game,route,atlas:id==="map-atlas",
        resize:()=>{if(this.rendered) this.setPosition({height:"auto"});}});
      return this.panel;
    }
    _replaceHTML(result,content) {content.replaceChildren(result);}
    async close(options) {
      if(this.panel?.working) {
        ui.notifications.warn("Сначала останови конвертацию или дождись завершения.");
        return this;
      }
      return super.close(options);
    }
  }
  game.settings.registerMenu(id,"converter",{
    name:"Конвертер",label:"Конвертер",icon:"fa-solid fa-file-image",restricted:true,type:Converter,
    hint:"Заменить медиа в папке на WebP и WebM и обновить пути в файлах и текущем мире."
  });
}
