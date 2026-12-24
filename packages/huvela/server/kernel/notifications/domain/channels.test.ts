import { describe, expect, it } from 'vitest';
import { type TypeChannels, channelsFor, organizationChannels, refusePreference, refuseSetting } from './channels';

const optional: TypeChannels = { channels: ['in_app', 'email'], mandatory: false };
const optionalAppOnly: TypeChannels = { channels: ['in_app'], mandatory: false };
const mandatory: TypeChannels = { channels: ['in_app'], mandatory: true };

describe('the channels of a notification', () => {
  it('are the type\'s defaults while nobody changed anything', () => {
    expect(channelsFor(optional, null, null)).toEqual(['in_app', 'email']);
    expect(channelsFor(mandatory, null, null)).toEqual(['in_app']);
  });

  it('follow the Organization\'s setting for the type', () => {
    expect(channelsFor(optionalAppOnly, { enabled: true, channels: ['email', 'in_app'] }, null)).toEqual(['in_app', 'email']);
    expect(channelsFor(optional, { enabled: true, channels: ['email'] }, null)).toEqual(['email']);
  });

  it('are none when the Organization switched an optional type off', () => {
    expect(channelsFor(optional, { enabled: false, channels: ['in_app'] }, null)).toEqual([]);
  });

  it('lose what the recipient muted on an optional type', () => {
    expect(channelsFor(optional, null, { muted: ['email'] })).toEqual(['in_app']);
    expect(channelsFor(optional, null, { muted: ['in_app', 'email'] })).toEqual([]);
    expect(channelsFor(optional, { enabled: true, channels: ['in_app'] }, { muted: ['email'] })).toEqual(['in_app']);
  });

  it('always include the app for a mandatory type, whatever the setting or the preference says', () => {
    expect(channelsFor(mandatory, { enabled: false, channels: [] }, { muted: ['in_app'] })).toEqual(['in_app']);
    expect(channelsFor(mandatory, { enabled: true, channels: ['email'] }, { muted: ['email'] })).toEqual(['in_app', 'email']);
    expect(organizationChannels(mandatory, { enabled: true, channels: ['email'] })).toEqual(['in_app', 'email']);
  });
});

describe('an Organization\'s setting', () => {
  it('may switch an optional type off or change its channels', () => {
    expect(refuseSetting(optional, { enabled: false, channels: [] })).toBeNull();
    expect(refuseSetting(optional, { enabled: true, channels: ['email'] })).toBeNull();
  });

  it('may add a channel to a mandatory type', () => {
    expect(refuseSetting(mandatory, { enabled: true, channels: ['in_app', 'email'] })).toBeNull();
  });

  it('may not switch a mandatory type off or take the app away from it', () => {
    expect(refuseSetting(mandatory, { enabled: false, channels: ['in_app'] })).toBe('mandatory_type');
    expect(refuseSetting(mandatory, { enabled: true, channels: ['email'] })).toBe('mandatory_in_app');
  });

  it('needs a channel while the type is on, and only known channels', () => {
    expect(refuseSetting(optional, { enabled: true, channels: [] })).toBe('no_channel');
    expect(refuseSetting(optional, { enabled: true, channels: ['sms' as 'email'] })).toBe('unknown_channel');
  });
});

describe('a personal preference', () => {
  it('may mute any channel of an optional type', () => {
    expect(refusePreference(optional, { muted: ['in_app', 'email'] })).toBeNull();
  });

  it('may not mute a mandatory type', () => {
    expect(refusePreference(mandatory, { muted: ['in_app'] })).toBe('mandatory_type');
    expect(refusePreference(mandatory, { muted: ['email'] })).toBe('mandatory_type');
    expect(refusePreference(mandatory, { muted: [] })).toBeNull();
  });
});
