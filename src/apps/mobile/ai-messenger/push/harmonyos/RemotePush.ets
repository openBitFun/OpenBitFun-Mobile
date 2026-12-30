import { UIAbility, Want } from '@kit.AbilityKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { pushService } from '@kit.PushKit';

export class RemotePush {
  private dir: string = '';
  private watcher: fs.Watcher | undefined;

  start(ability: UIAbility): void {
    this.dir = ability.context.filesDir + '/nsh/' + ability.context.abilityInfo.bundleName + '/push';
    try {
      if (!fs.accessSync(this.dir)) fs.mkdirSync(this.dir, true);
      this.watcher = fs.createWatcher(this.dir, 0x08, (event) => {
        if (event.fileName.endsWith('/enabled')) this.request();
      });
      this.watcher.start();
      pushService.on('tokenUpdate', ability, this.tokenChanged);
      this.request();
    } catch { /* Local notifications stay available without Push Kit. */ }
  }

  private tokenChanged = (token: string): void => {
    try {
      if (fs.accessSync(this.dir + '/enabled')) this.save('token', token);
    } catch {}
  };

  private request(): void {
    if (!fs.accessSync(this.dir + '/enabled')) return;
    pushService.getToken().then(this.tokenChanged).catch(() => {});
  }

  private save(name: string, value: string): void {
    const path = this.dir + '/' + name;
    const file = fs.openSync(path + '.tmp', fs.OpenMode.WRITE_ONLY | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
    try { fs.writeSync(file.fd, value); } finally { fs.closeSync(file.fd); }
    fs.renameSync(path + '.tmp', path);
  }

  press(want: Want): void {
    const event = want.parameters?.['obfPush'];
    if (typeof event !== 'string' || !/^[a-f0-9]{32}$/.test(event)) return;
    try { this.save('press', event); } catch {}
  }

  stop(): void {
    try { this.watcher?.stop(); } catch {}
    try { pushService.off('tokenUpdate', this.tokenChanged); } catch {}
  }
}
