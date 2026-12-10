import {
  formatChatgptCredits,
  type ChatgptModelCreditCost,
} from '../packages/shared/src/chatgptUsage';

export function describeChatgptCreditCost(cost: ChatgptModelCreditCost) {
  if (cost.perImage === null) return null;
  const images = `${cost.images} image${cost.images === 1 ? '' : 's'}`;
  return `${cost.imageModel}: about ${formatChatgptCredits(cost.perImage)} credits per image (last ${images})`;
}
