import { getNumberEnv, getStringEnv } from '../shared/env';

// Read only when syncing. Keep signing credentials out of Egg's config dump.
export function billingCredentials() {
  const accessKeyId = getStringEnv('VOLCENGINE_ACCESS_KEY_ID');
  const secretKey = getStringEnv('VOLCENGINE_SECRET_ACCESS_KEY');
  if (!accessKeyId || !secretKey) throw new Error('账单凭证未配置');
  return { accessKeyId, secretKey, region: getStringEnv('VOLCENGINE_REGION', 'cn-beijing') };
}
export const billingEnabled = () => getStringEnv('VOLCENGINE_BILLING_ENABLED') === 'true';
export const canReadBills = (id: number) =>
  Number.isSafeInteger(id) && id > 0 && id === getNumberEnv('VOLCENGINE_BILLING_OWNER_ID', 0);
