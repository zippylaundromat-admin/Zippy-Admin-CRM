import { EntityDetail } from '@/features/management/components/EntityDetail'
import { offersDefinition } from '../data/definition'
import { OfferTools } from '../components/OfferTools'
export function OfferDetailPage() { return <EntityDetail definition={offersDefinition} tools={(row) => <OfferTools row={row} />} /> }
