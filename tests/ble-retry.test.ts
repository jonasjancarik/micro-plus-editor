import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SERVICE, REQUEST, RESPONSE } from '../src/transport/types';
import { CapacitorBleTransport } from '../src/transport/capacitor-ble';

const ble = vi.hoisted(() => ({
  platform: vi.fn(() => 'android'),
  requestLEScan: vi.fn(async (_options, report) => report({ device: { deviceId: 'amp' }, rssi: -50 })),
  stopLEScan: vi.fn(),
  initialize: vi.fn(),
  getDevices: vi.fn(async () => [{}]),
  connect: vi.fn(),
  getServices: vi.fn(),
  discoverServices: vi.fn(),
  startNotifications: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: ble.platform } }));
vi.mock('@capacitor-community/bluetooth-le', () => ({ BleClient: ble }));
const good = [
  { uuid: SERVICE.toUpperCase(), characteristics: [REQUEST, RESPONSE].map((uuid) => ({ uuid, properties: {} })) },
];
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('localStorage', { getItem: () => 'amp', setItem: vi.fn(), removeItem: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

for (const waits of [0, 1, 2])
  it(['connects immediately', 'waits for late services', 'refreshes missing services on Android'][waits]!, async () => {
    ble.getServices.mockReturnValue(good);
    for (let i = 0; i < waits; i++) ble.getServices.mockReturnValueOnce([]);
    const job = new CapacitorBleTransport().connect();
    await vi.runAllTimersAsync();
    await job;
    expect(ble.discoverServices).toHaveBeenCalledTimes(waits === 2 ? 1 : 0);
    expect(ble.startNotifications).toHaveBeenCalledOnce();
  });

for (const [i, list] of [
  [],
  [{ uuid: '1800' }],
  [{ uuid: SERVICE, characteristics: [] }],
  [{ uuid: SERVICE, characteristics: [{ uuid: REQUEST }] }],
].entries())
  it('reports missing GATT data with code G' + i, async () => {
    ble.getServices.mockReturnValue(list);
    const job = expect(new CapacitorBleTransport().connect()).rejects.toThrow('G' + i);
    await vi.runAllTimersAsync();
    await job;
    expect(ble.startNotifications).not.toHaveBeenCalled();
    expect(localStorage.removeItem).toHaveBeenCalled();
  });

it('rescans after failed identification without repeatedly refreshing the same device', async () => {
  ble.getServices.mockReturnValue([]);
  const transport = new CapacitorBleTransport();
  for (let attempt = 0; attempt < 2; attempt++) {
    const job = expect(transport.connect()).rejects.toThrow('G0');
    await vi.runAllTimersAsync();
    await job;
  }
  expect(ble.requestLEScan).toHaveBeenCalledOnce();
  expect(ble.discoverServices).toHaveBeenCalledOnce();
  expect(localStorage.setItem).not.toHaveBeenCalled();
});

it('does not request Android service rediscovery on iOS', async () => {
  ble.platform.mockReturnValueOnce('ios');
  ble.getServices.mockReturnValue([]);
  await expect(new CapacitorBleTransport().connect()).rejects.toThrow('G0');
  expect(ble.discoverServices).not.toHaveBeenCalled();
});
