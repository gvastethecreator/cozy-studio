export interface ToastMessage {
  id: string;
  message: string;
  type: 'error' | 'success' | 'info' | 'warning';
  duration?: number;
  placement?: 'status';
  action?: { label: string; run: () => void | Promise<void> };
}
