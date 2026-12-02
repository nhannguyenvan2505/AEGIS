import { Screen } from '../components/Screen';
import { CameraScreen } from '../features/camera/CameraScreen';
export default function Page() {
  return (
    <Screen title="Camera giám sát">
      <CameraScreen />
    </Screen>
  );
}
