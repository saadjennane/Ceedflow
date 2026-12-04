/** La messagerie de l'équipe, dans le centre où l'on travaille. */
import { Messenger } from '../ui/Messenger';

export function MessagesPage() {
  return (
    <div className="page">
      <Messenger base="/api/messages" side="staff" />
    </div>
  );
}
