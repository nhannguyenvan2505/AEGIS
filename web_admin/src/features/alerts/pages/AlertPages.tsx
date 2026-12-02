import * as Tabs from '@radix-ui/react-tabs';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { Card } from '../../../shared/ui/Card';
import { AlertsTab } from '../components/AlertsTab';
import { NotificationsTab } from '../components/NotificationsTab';

export default function AlertsPage() {
  return (
    <>
      <PageHeader title="Cảnh báo & thông báo" subtitle="Theo dõi cảnh báo của hệ thống; soạn và theo dõi thông báo gửi tới người dùng" />
      <Card>
        <Tabs.Root defaultValue="alerts">
          <Tabs.List className="tabs"><Tabs.Trigger value="alerts">Cảnh báo</Tabs.Trigger><Tabs.Trigger value="notifications">Thông báo</Tabs.Trigger></Tabs.List>
          <Tabs.Content value="alerts"><AlertsTab /></Tabs.Content>
          <Tabs.Content value="notifications"><NotificationsTab /></Tabs.Content>
        </Tabs.Root>
      </Card>
    </>
  );
}
