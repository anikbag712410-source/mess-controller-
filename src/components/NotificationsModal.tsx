import type { NotificationItem } from '../services/messFirestore.ts';

interface NotificationsModalProps {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
}

export function NotificationsModal({
  open,
  notifications,
  onClose,
  onMarkRead,
  onMarkAllRead,
}: NotificationsModalProps) {
  if (!open) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Mess Notifications"
    >
      <div className="w-full sm:max-w-md bg-light-surface-container-lowest rounded-t-2xl sm:rounded-md card-3d border border-light-outline-variant overflow-hidden flex flex-col max-h-[82vh]">
        <header className="bg-gradient-to-r from-light-primary via-light-primary-container to-light-secondary text-light-on-primary px-gutter-lg py-gutter-md flex items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <span className="material-symbols-outlined text-light-secondary-container">
              notifications
            </span>
            <div>
              <h2 className="font-headline text-headline-md">Notifications</h2>
              <p className="font-body text-body-sm text-light-on-primary-container">
                {unreadCount} unread alerts
              </p>
            </div>
          </div>
          <div className="flex items-center gap-gutter-sm">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="px-2.5 py-1.5 rounded bg-light-primary text-light-on-primary-container font-label text-label-sm hover:bg-light-tertiary transition-colors whitespace-nowrap"
              >
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="w-9 h-9 rounded-full bg-light-primary flex items-center justify-center text-light-on-primary hover:bg-light-tertiary"
            >
              <span className="material-symbols-outlined text-title-md">close</span>
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-gutter-md flex flex-col gap-gutter-sm">
          {notifications.length === 0 ? (
            <div className="py-10 text-center flex flex-col items-center gap-2">
              <span className="material-symbols-outlined text-3xl text-light-on-surface-variant">
                notifications_off
              </span>
              <p className="font-body text-body-md text-light-on-surface-variant">
                No mess alerts right now.
              </p>
            </div>
          ) : (
            notifications.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (!item.read) void onMarkRead(item.id);
                }}
                className={`text-left rounded-md p-gutter-md border transition-colors flex flex-col gap-1 ${
                  item.read
                    ? 'bg-light-surface-container-low border-light-outline-variant opacity-80'
                    : 'bg-light-surface-container-lowest border-light-secondary shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-lg text-light-primary">{item.title}</span>
                  <span className="font-label text-label-sm text-light-secondary uppercase">
                    {item.read ? 'Read' : 'New'}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">{item.body}</p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
