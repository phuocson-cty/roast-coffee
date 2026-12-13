import { expect, test } from 'vitest';
import { listPorts, type PortFs } from '../src/discovery.js';

type FakeOpts = {
  platform?: string;
  dirs?: Record<string, string[]>;
  files?: Record<string, string>;
  real?: Record<string, string>;
  exists?: string[];
};

function fakeFs(o: FakeOpts): PortFs {
  const dirs = o.dirs ?? {};
  const files = o.files ?? {};
  const real = o.real ?? {};
  const exists = new Set(o.exists ?? []);
  return {
    platform: o.platform ?? 'linux',
    readdir: (p) => {
      const d = dirs[p];
      if (!d) throw new Error(`ENOENT ${p}`);
      return d;
    },
    exists: (p) => exists.has(p),
    readFile: (p) => {
      const f = files[p];
      if (f === undefined) throw new Error(`ENOENT ${p}`);
      return f;
    },
    realpath: (p) => real[p] ?? p,
  };
}

test('listPorts returns [] off Linux', () => {
  const fs = fakeFs({ platform: 'win32', exists: ['/dev/roaster'], dirs: { '/dev': ['ttyUSB0'] } });
  expect(listPorts(fs)).toEqual([]);
});

test('listPorts lists roaster, by-id and tty devices without duplicates', () => {
  const fs = fakeFs({
    exists: ['/dev/roaster'],
    dirs: {
      '/dev': ['null', 'ttyACM0', 'ttyS0', 'ttyUSB0', 'ttyUSB1'],
      '/dev/serial/by-id': ['usb-FTDI_FT232R-if00-port0', 'usb-QinHeng_CH340-if00'],
    },
    real: {
      '/dev/roaster': '/dev/ttyUSB0',
      '/dev/serial/by-id/usb-FTDI_FT232R-if00-port0': '/dev/ttyUSB0',
      '/dev/serial/by-id/usb-QinHeng_CH340-if00': '/dev/ttyUSB1',
    },
    files: {
      // usb-serial: device/.. is the interface directory; the USB device is one level further up
      '/sys/class/tty/ttyUSB0/device/../../idVendor': '0403\n',
      '/sys/class/tty/ttyUSB0/device/../../idProduct': '6001\n',
      '/sys/class/tty/ttyUSB1/device/../../idVendor': '1a86\n',
      '/sys/class/tty/ttyUSB1/device/../../idProduct': '7523\n',
      // cdc-acm: device/.. is already the USB device
      '/sys/class/tty/ttyACM0/device/../idVendor': '2341\n',
      '/sys/class/tty/ttyACM0/device/../idProduct': '0043\n',
    },
  });
  expect(listPorts(fs)).toEqual([
    { path: '/dev/roaster', vid: '0403', pid: '6001', label: 'roaster (udev)' },
    { path: '/dev/serial/by-id/usb-QinHeng_CH340-if00', vid: '1a86', pid: '7523', label: 'usb-QinHeng_CH340-if00' },
    { path: '/dev/ttyACM0', vid: '2341', pid: '0043', label: 'ttyACM0' },
  ]);
});

test('listPorts never mixes sysfs levels: vid one level up and pid two levels up give neither', () => {
  const fs = fakeFs({
    dirs: { '/dev': ['ttyUSB2'] },
    files: {
      '/sys/class/tty/ttyUSB2/device/../idVendor': '0403\n',
      '/sys/class/tty/ttyUSB2/device/../../idProduct': '6001\n',
    },
  });
  expect(listPorts(fs)).toEqual([{ path: '/dev/ttyUSB2', label: 'ttyUSB2' }]);
});

test('a by-id device is listed under its by-id link, not /dev/ttyUSBn', () => {
  const link = '/dev/serial/by-id/usb-QinHeng_CH340-if00';
  const fs = fakeFs({
    dirs: { '/dev': ['ttyUSB1'], '/dev/serial/by-id': ['usb-QinHeng_CH340-if00'] },
    real: { [link]: '/dev/ttyUSB1' },
    files: {
      '/sys/class/tty/ttyUSB1/device/../../idVendor': '1a86\n',
      '/sys/class/tty/ttyUSB1/device/../../idProduct': '7523\n',
    },
  });
  expect(listPorts(fs)).toEqual([{ path: link, vid: '1a86', pid: '7523', label: 'usb-QinHeng_CH340-if00' }]);
});

test('listPorts never throws: unreadable directories and sysfs files count as absent', () => {
  const none = fakeFs({});
  expect(listPorts(none)).toEqual([]);
  const broken: PortFs = {
    ...none,
    exists: () => {
      throw new Error('EACCES');
    },
    realpath: () => {
      throw new Error('ELOOP');
    },
    readdir: (p) => {
      if (p === '/dev') return ['ttyUSB0'];
      throw new Error('ENOENT');
    },
  };
  expect(listPorts(broken)).toEqual([{ path: '/dev/ttyUSB0', label: 'ttyUSB0' }]);
});
