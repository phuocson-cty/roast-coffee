// Types only: importing serialport loads its native binary, and a binary that cannot load must fail the port open,
// not every process that imports this package.
import type { SerialPort, SerialPortMock } from 'serialport';
import type { ModbusProfile } from './profile.js';
import type { ModbusLink } from './client.js';

/**
 * A `ModbusLink` over a serial port. It sends what it is given, so only frames from `readRequest` may be
 * written to it. `Port` is for tests, which pass `SerialPortMock`; without it serialport is loaded here.
 */
export async function openSerialLink(
  path: string,
  serial: ModbusProfile['serial'],
  Port?: typeof SerialPort | typeof SerialPortMock,
): Promise<ModbusLink> {
  // The two classes differ only in their binding, but TypeScript cannot construct a union of them.
  const Ctor = (Port ?? (await import('serialport')).SerialPort) as typeof SerialPortMock;
  const port = new Ctor({ path, ...serial, autoOpen: false });
  let received: Buffer[] = [];
  let lost: Error | null = null;
  let wake = () => {};
  const lose = (why?: Error | null) => {
    lost ??= new Error(why ? `serial port ${path}: ${why.message}` : `serial port ${path} closed`);
    wake();
  };
  port.on('data', (chunk: Buffer) => {
    received.push(chunk);
    wake();
  });
  port.on('error', lose); // without a listener it would end the process
  port.on('close', lose);
  port.on('end', () => lose());
  await new Promise<void>((resolve, reject) => port.open((err) => (err ? reject(err) : resolve())));

  const run = (start: (done: (err?: Error | null) => void) => void) =>
    new Promise<void>((resolve, reject) => {
      // A closed SerialPort holds a write until it is opened again, so it must not get one.
      if (lost || !port.isOpen) return reject(lost ?? new Error(`serial port ${path} closed`));
      start((err) => (err ? reject(err) : resolve()));
    });

  return {
    flush: async () => {
      await run((done) => port.flush(done));
      received = [];
    },
    write: (frame) => run((done) => port.write(frame, done)),
    receive: (ms) =>
      new Promise<Buffer | null>((resolve, reject) => {
        let timer: NodeJS.Timeout | undefined;
        const done = () => {
          clearTimeout(timer);
          wake = () => {};
          if (lost) reject(lost);
          else resolve(received.length ? Buffer.concat(received.splice(0)) : null);
        };
        if (lost || received.length) return done();
        timer = setTimeout(done, ms);
        wake = done;
      }),
    close: () =>
      new Promise<void>((resolve) => {
        if (!port.isOpen) return resolve();
        port.close(() => resolve());
      }),
  };
}
