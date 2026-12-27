import { requireOptionalNativeModule } from "expo";
import type { CardOcr as Api } from "../../src/cardReader";

/**
 * Text recognition on the device (Apple Vision). Null where the build has no
 * such module: Android, the web and Expo Go.
 */
export const CardOcr = requireOptionalNativeModule<Api>("CardOcr");
