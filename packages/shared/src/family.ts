/**
 * Family loop ("Ghar walon ko bhejo"). A buyer who says the family decides gets a link to forward; a family
 * member who picks a visit slot on that page upgrades the decision-maker signal from joint_absent (5) to
 * joint_present (10). The rubric itself does not change.
 */

/**
 * The decision-maker text Chhaano writes when the family picks a slot on the family page. parseDecisionMaker
 * reads "saath" as joint_present. A later agent save that says "wife se puchna hai" again must not undo it,
 * so the qualification service keeps this value once it is set.
 */
export const FAMILY_DECISION = "family saath aayegi (family page)";

/** Kipps contact tag for a lead whose family answered on the family page. */
export const FAMILY_TAG = "family-engaged";
