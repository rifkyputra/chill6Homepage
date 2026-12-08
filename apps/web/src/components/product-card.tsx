import { useState } from "react";
import { AVAILABILITY_LABEL, type Product } from "@/lib/catalog";
import { orderMessage, whatsappLink } from "@/lib/whatsapp-config";
import { RollText } from "./roll-text";

export function ProductCard({ product }: { product: Product }) {
	const available = product.availability === "available";
	const plans = product.plans;
	const [planIndex, setPlanIndex] = useState(0);
	const [optionIndex, setOptionIndex] = useState(0);

	const activePlan = plans?.[planIndex];
	const activeOption = activePlan?.options[optionIndex];

	const displayPrice = activeOption?.price ?? product.price ?? "";
	const displayNote = activePlan ? activePlan.note : product.note;

	const orderTarget = activeOption
		? activePlan?.name
			? `${product.name} - ${activePlan.name} (${activeOption.label} - ${activeOption.price})`
			: `${product.name} (${activeOption.label} - ${activeOption.price})`
		: product.name;

	const badgeText = !available
		? AVAILABILITY_LABEL[product.availability]
		: plans?.length === 1 && activePlan?.name
			? activePlan.name
			: null;

	return (
		<article className="flex flex-col justify-between gap-6 rounded-card bg-ink-800 p-4">
			<div className="flex flex-col gap-3">
				<div className="flex items-start justify-between gap-3">
					<h3 className="font-semibold text-base tracking-[-0.02em]">
						{product.name}
					</h3>
					{badgeText && (
						<span className="shrink-0 rounded-full bg-ink-950 px-2 py-0.5 font-mono text-ink-500 text-xs">
							{badgeText}
						</span>
					)}
				</div>

				{plans && plans.length > 1 && (
					<fieldset className="inline-flex w-fit gap-1 rounded-control bg-ink-900 p-1">
						<legend className="sr-only">Paket {product.name}</legend>
						{plans.map((plan, idx) => (
							<button
								key={plan.name}
								type="button"
								aria-pressed={idx === planIndex}
								onClick={() => {
									setPlanIndex(idx);
									setOptionIndex(0);
								}}
								className="inline-flex h-7 items-center rounded-[6px] px-2.5 font-semibold text-ink-500 text-xs transition-colors hover:text-paper aria-pressed:bg-paper aria-pressed:text-ink-950"
							>
								{plan.name}
							</button>
						))}
					</fieldset>
				)}

				{activePlan && activePlan.options.length > 0 && (
					<fieldset className="flex flex-wrap gap-1.5">
						<legend className="sr-only">Durasi {product.name}</legend>
						{activePlan.options.map((opt, idx) => (
							<button
								key={opt.label}
								type="button"
								aria-pressed={idx === optionIndex}
								onClick={() => setOptionIndex(idx)}
								className="inline-flex h-7 items-center rounded-control bg-ink-900 px-2.5 font-mono text-ink-500 text-xs transition-colors hover:bg-ink-700 hover:text-paper aria-pressed:bg-paper aria-pressed:text-ink-950"
							>
								{opt.label}
							</button>
						))}
					</fieldset>
				)}
			</div>

			<div className="flex flex-col gap-3">
				<div>
					<p className="font-mono font-semibold text-base">{displayPrice}</p>
					{displayNote && <p className="text-ink-500 text-sm">{displayNote}</p>}
				</div>
				{available ? (
					<a
						href={whatsappLink(orderMessage(orderTarget))}
						target="_blank"
						rel="noreferrer"
						className="inline-flex h-9 w-fit items-center rounded-control bg-paper px-3.5 font-semibold text-ink-950 text-sm"
					>
						<RollText>Pesan via WhatsApp</RollText>
					</a>
				) : (
					<span className="inline-flex h-9 items-center text-ink-500 text-sm">
						Belum bisa dipesan
					</span>
				)}
			</div>
		</article>
	);
}
