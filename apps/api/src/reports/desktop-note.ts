import { execFile } from 'node:child_process';

/** Shows a short note on the desktop, also when the page is closed. */
export type DesktopNote = (text: string) => void;

/** Uses what every Linux desktop has. Without it nothing happens. */
export const linuxNote: DesktopNote = (text) => {
  execFile('notify-send', ['--app-name=alter-ego', '--', 'Your clone', text], () => undefined);
};
