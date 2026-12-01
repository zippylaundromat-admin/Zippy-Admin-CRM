import { EntityDetail } from '@/features/management/components/EntityDetail'
import { inventoryDefinition } from '../data/definition'
import { StockTools } from '../components/StockTools'
export function InventoryDetailPage() { return <EntityDetail definition={inventoryDefinition} tools={(row) => <StockTools item={row} />} /> }
