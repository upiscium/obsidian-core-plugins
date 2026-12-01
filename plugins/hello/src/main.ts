import { Notice, Plugin } from "obsidian";

export default class HelloPlugin extends Plugin {
  async onload() {
    this.addCommand({
      id: "hello",
      name: "Hello (install check)",
      callback: () => new Notice(`Upiscium Core Hello (update check #2): ${this.manifest.version}`)
    });
  }
}
