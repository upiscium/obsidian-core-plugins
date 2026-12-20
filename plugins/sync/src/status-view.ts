import { ItemView, type WorkspaceLeaf } from 'obsidian';
import { describeStatus } from './status-text';
import type { VaultSyncHost } from './ui-api';
import { TimingsModal } from './ui';

export const STATUS_VIEW = 'vaultsync-status';

/** "Sync status": what is running now (phase, counts, elapsed time), the last result and the automatic-sync setting.
 * Works where the status bar is hidden (phones). Updates on every status change and once a second while open. */
export class SyncStatusView extends ItemView {
  private title!: HTMLElement;
  private bar!: HTMLElement;
  private fill!: HTMLElement;
  private details!: HTMLElement;
  private stop: (() => void) | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly host: VaultSyncHost & { manifest?: { name: string } }) { super(leaf); }
  getViewType(): string { return STATUS_VIEW; }
  getDisplayText(): string { return '同期の状況'; }
  getIcon(): string { return 'activity'; }

  async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass('vaultsync-status-view');
    this.title = root.createEl('h3', { cls: 'vaultsync-status-title' });
    this.bar = root.createDiv({ cls: 'vaultsync-status-bar' });
    this.fill = this.bar.createDiv({ cls: 'vaultsync-status-fill' });
    this.details = root.createDiv({ cls: 'vaultsync-status-details' });
    const actions = root.createDiv({ cls: 'vaultsync-status-actions' });
    actions.createEl('button', { text: '今すぐ同期', cls: 'mod-cta' }).addEventListener('click', () => this.host.startManualSync());
    actions.createEl('button', { text: '所要時間' }).addEventListener('click', () => new TimingsModal(this.host).open());
    this.stop = this.host.onStatusChange(() => this.render());
    this.registerInterval(window.setInterval(() => this.render(), 1000));
    this.render();
  }

  async onClose(): Promise<void> { this.stop?.(); this.stop = null; }

  private render(): void {
    const text = describeStatus(this.host.statusSnapshot(), Date.now());
    this.title.setText(text.title);
    this.bar.toggleClass('is-hidden', text.percent === null);
    this.fill.style.width = `${text.percent ?? 0}%`;
    this.details.empty();
    for (const line of text.lines) this.details.createEl('p', { text: line });
  }
}
