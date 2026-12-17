import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge, DesktopCommand } from '@alter-ego/shared';

const listeners = new Map<DesktopCommand, () => void>();
/** The key was pressed while the page was still loading. */
let talkWaits = false;

ipcRenderer.on('command', (_event, command: DesktopCommand) => {
  const run = listeners.get(command);
  if (run) run();
  else if (command === 'talk') talkWaits = true;
});

/** The only things a page can do with the window. */
const bridge: DesktopBridge = {
  report: (state) => ipcRenderer.send('report', state),
  on: (command, run) => {
    listeners.set(command, run);
    if (command === 'talk' && talkWaits) {
      talkWaits = false;
      run();
    }
    return () => {
      if (listeners.get(command) === run) listeners.delete(command);
    };
  },
  closeTalk: () => ipcRenderer.send('close-talk'),
  startEngine: () => ipcRenderer.send('start-engine'),
};

contextBridge.exposeInMainWorld('alterEgoDesktop', bridge);
