import { useMemo, useState } from "react";

import { BlockRenderer } from "../renderer.js";
import type { Block, BlockInteraction } from "../types.js";

export interface DocumentDesignerPanelProps {
	/** Existing approved gallery/layout seed selected by the operator. */
	seedTemplateId: string;
	schemaPaths: string[];
	blocks: Block[];
	workflowActions: string[];
	onChange?: (next: { seedTemplateId: string; blocks: Block[]; workflowActions: string[] }) => void;
}

/**
 * D0/D1 host surface for LedgerWriter's schema-bound designer.
 * EmDash supplies the TSX block renderer; LedgerWriter owns template/workflow
 * validation and immutable publication in its domain contract.
 */
export function DocumentDesignerPanel({ seedTemplateId, schemaPaths, blocks, workflowActions, onChange }: DocumentDesignerPanelProps) {
	const [selectedPath, setSelectedPath] = useState(schemaPaths[0] ?? "");
	const [selectedAction, setSelectedAction] = useState(workflowActions[0] ?? "view");
	const [draftBlocks, setDraftBlocks] = useState(blocks);
	const [draftActions, setDraftActions] = useState(workflowActions);
	const preview = useMemo(() => draftBlocks, [draftBlocks]);
	const update = (nextBlocks: Block[], nextActions = draftActions) => {
		setDraftBlocks(nextBlocks);
		setDraftActions(nextActions);
		onChange?.({ seedTemplateId, blocks: nextBlocks, workflowActions: nextActions });
	};
	const addField = () => update([...draftBlocks, { type: "fields", block_id: `field-${draftBlocks.length + 1}`, fields: [{ label: selectedPath, value: `{{${selectedPath}}}` }] }]);
	const toggleAction = () => {
		const next = draftActions.includes(selectedAction) ? draftActions.filter((action) => action !== selectedAction) : [...draftActions, selectedAction];
		update(draftBlocks, next);
	};
	return (
		<section aria-label="LedgerWriter document designer" className="flex flex-col gap-4">
			<header>
				<h2 className="text-xl font-bold">Document designer</h2>
				<p>Start from the approved {seedTemplateId} design, bind fields to the registered schema, then review workflow actions before publishing.</p>
			</header>
			<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				<aside className="flex flex-col gap-3" aria-label="Designer controls">
					<label>Schema field<select value={selectedPath} onChange={(event) => setSelectedPath(event.target.value)}>{schemaPaths.map((path) => <option key={path}>{path}</option>)}</select></label>
					<button type="button" onClick={addField}>Add bound field</button>
					<label>Workflow action<select value={selectedAction} onChange={(event) => setSelectedAction(event.target.value)}>{["view", "share", "print", "mail", "file", "pay", "sign", "accept", "request_changes", "verify", "submit_evidence", "download", "upload_evidence"].map((action) => <option key={action}>{action}</option>)}</select></label>
					<button type="button" onClick={toggleAction}>{draftActions.includes(selectedAction) ? "Remove action" : "Allow action"}</button>
					<p aria-live="polite">Allowed actions: {draftActions.join(", ") || "none"}</p>
				</aside>
				<div className="rounded border p-4" aria-label="Designer preview"><h3>Preview</h3><BlockRenderer blocks={preview} onAction={(_interaction: BlockInteraction) => undefined} /></div>
				<pre aria-label="Designer draft" className="overflow-auto">{JSON.stringify({ seedTemplateId, blocks: draftBlocks, workflowActions: draftActions }, null, 2)}</pre>
			</div>
		</section>
	);
}
