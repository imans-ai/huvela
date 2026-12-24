import { registerCommentRetention, registerCommentSettings } from '../../areas/climate';
import { registerClimateEthics } from '../../areas/climate/ports';
import { ethicsChannelStatus, referToEthics } from '../../areas/governance';

export function register(): void {
  registerCommentRetention();
  registerCommentSettings();
  registerClimateEthics({ channel: ethicsChannelStatus, refer: referToEthics });
}
