/** Label that rolls to a copy of itself when its link or button is hovered or active (CSS in index.css). */
export function RollText({ children }: { children: string }) {
	return (
		<span className="roll">
			<span>{children}</span>
			<span aria-hidden="true">{children}</span>
		</span>
	);
}
