import Storefront from './storefront'
import { rewardsConfig } from './recompensas/rewards.mjs'

export default function Home() {
  return <Storefront rewardsEnabled={Boolean(rewardsConfig())} />
}
