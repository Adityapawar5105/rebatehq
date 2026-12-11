import {salesInput} from '../rebate/input';
import type {Engine} from '../vault/engine';
import {MARGIN} from './sql';
import {rows} from '../pricing/rules';
import {fail} from '../pricing/grid';
import {sqlText as Q} from '../spike/exact';
import {gridPage,gridQuery} from '../grid/sql';
import type {GridSpec} from '../grid/core';
export const SERVICE_GRID:GridSpec={source_name:'text',invoice_id:'text',customer_id:'text',freight:'money',margin:'money'};
export const SMALL_ORDER_CENTS='25000';
/** File + invoice + customer + date; missing invoice IDs remain separate lines. */
export const invoiceKey=(alias='s')=>`length(${alias}.source_id)::VARCHAR||':'||${alias}.source_id||'|'||CASE WHEN ${alias}.invoice_id IS NULL THEN 'N'||${alias}.line_id::VARCHAR ELSE 'V'||length(${alias}.invoice_id)::VARCHAR||':'||${alias}.invoice_id END||'|'||length(${alias}.customer_id)::VARCHAR||':'||${alias}.customer_id||'|'||${alias}.sale_date::VARCHAR`;
export const SERVICE_ORDERS=`SELECT ${invoiceKey()} invoice_key,any_value(s.source_id) source_id,any_value(s.invoice_id) invoice_id,any_value(s.customer_id) customer_id,any_value(s.sale_date)::VARCHAR sale_date,count(*) lines,count(s.cost_cents) costed,sum(s.list_cents-s.discount_cents) net,sum(s.freight_cents) freight,sum(${MARGIN}) margin FROM sales_lines s WHERE s.line_kind='sale' GROUP BY 1`;
export async function serviceOrderSql(e:Engine){return SERVICE_ORDERS.replace('FROM sales_lines','FROM '+await salesInput(e));}
/** Orders that lose money only because of freight, worst first. A grid (7V-3a): sort and filter run here. */
export async function serviceOrders(e:Engine,offset=0,grid?:unknown){
 offset=Math.max(0,Math.floor(offset));const q=gridQuery(SERVICE_GRID,grid);
 const page=await gridPage(e,`SELECT o.invoice_key,o.source_id,coalesce((SELECT sf.name FROM source_files sf WHERE sf.id=o.source_id),o.source_id) source_name,o.invoice_id,o.customer_id,o.sale_date,o.net::VARCHAR net,o.freight::VARCHAR freight,o.margin::VARCHAR margin,o.margin AS margin_order,coalesce(f.free_delivery,false) free_delivery FROM (${await serviceOrderSql(e)})o LEFT JOIN sales_service_flags f USING(invoice_key) WHERE o.freight>0 AND o.costed=o.lines AND o.margin<0 AND o.margin+o.freight>=0`,SERVICE_GRID,q,{fallback:'g.margin_order,g.invoice_key',limit:50,offset});
 return {rows:page.rows.map(({margin_order:_,...r})=>r) as Record<string,any>[],offset,grid:page.grid};
}
export async function serviceFlagSql(e:Engine,key:string,free:boolean,actor:string){
 if(typeof key!=='string'||key.length>1200||typeof free!=='boolean')fail();
 if(!(await rows(e,`SELECT invoice_key FROM (${SERVICE_ORDERS})o WHERE invoice_key=${Q(key)}`)).length)fail();
 return `DELETE FROM sales_service_flags WHERE invoice_key=${Q(key)};INSERT INTO sales_service_flags VALUES(${Q(key)},${free},${Q(actor)},${Q(new Date().toISOString())});`;
}
// QA 30 Nov 2026 (speed): the leak finder groups orders on the invoice key's own columns (all NOT NULL but the invoice,
// whose absence makes the line its own order), which forms exactly the groups of SERVICE_ORDERS, and builds the text key
// only for the few orders that qualify, instead of for every line. Lines join their order the same way.
const ORDER_COLUMNS=`s.source_id,s.invoice_id,CASE WHEN s.invoice_id IS NULL THEN s.line_id END,s.customer_id,s.sale_date`;
export const SERVICE_LEAK_SQL=`DROP TABLE IF EXISTS temp.lf_service_alloc;
CREATE TEMP TABLE lf_service_alloc AS WITH orders AS(SELECT s.source_id,s.invoice_id,CASE WHEN s.invoice_id IS NULL THEN s.line_id END line_id,s.customer_id,s.sale_date,count(*) lines,count(s.cost_cents) costed,sum(s.list_cents-s.discount_cents) net,sum(s.freight_cents) freight,sum(${MARGIN}) margin FROM sales_lines s WHERE s.line_kind='sale' GROUP BY ${ORDER_COLUMNS}),
qualifying AS(SELECT o.*,coalesce(f.free_delivery,false) free_delivery FROM (SELECT *,${invoiceKey('orders')} invoice_key FROM orders WHERE costed=lines AND margin<0 AND freight>0 AND margin+freight>=0) o LEFT JOIN sales_service_flags f USING(invoice_key)),
weights AS(SELECT l.sid,l.line_id,o.invoice_key,-o.margin AS loss,-l.margin AS weight,o.net<=${SMALL_ORDER_CENTS} AS small,o.free_delivery FROM lf_lines l JOIN qualifying o ON o.source_id=l.source_id AND o.customer_id=l.customer_id AND o.sale_date=l.sale_date
 AND o.invoice_id IS NOT DISTINCT FROM l.invoice_id AND o.line_id IS NOT DISTINCT FROM (CASE WHEN l.invoice_id IS NULL THEN l.line_id END) WHERE l.margin<0),
cumulative AS(SELECT *,sum(weight) OVER(PARTITION BY invoice_key) total,sum(weight) OVER(PARTITION BY invoice_key ORDER BY sid,line_id ROWS UNBOUNDED PRECEDING) cumulative FROM weights)
SELECT *,CAST((CAST(loss AS HUGEINT)*cumulative)//total-(CAST(loss AS HUGEINT)*(cumulative-weight))//total AS BIGINT) allocation FROM cumulative;
INSERT INTO lf_keys VALUES(hash('small_order_loss|all'),'small_order_loss|all','small_order_loss'),(hash('free_delivery_loss|all'),'free_delivery_loss|all','free_delivery_loss');
INSERT INTO lf_hits SELECT hash('small_order_loss|all'),sid,line_id,allocation,NULL FROM lf_service_alloc WHERE small AND allocation>0;
INSERT INTO lf_hits SELECT hash('free_delivery_loss|all'),sid,line_id,allocation,NULL FROM lf_service_alloc WHERE free_delivery AND allocation>0;`;
