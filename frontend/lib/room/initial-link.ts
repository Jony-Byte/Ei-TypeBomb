import { customAlphabet } from "nanoid";
import { validateLink } from "../auth/validator";

const generate = customAlphabet(
    "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-",
    8,
);
const MAX_ATTEMPTS = 10;

export async function insertWithInitialRoomLink<T extends {
    error: { code: string; details?: string | null; message?: string } | null;
}>(
    insert: (link: string) => PromiseLike<T>,
    explicitLink?: string,
    generateLink: () => string = generate,
): Promise<T> {
    if (explicitLink !== undefined) return await insert(explicitLink);

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const link = generateLink();
        if (validateLink(link)) continue;
        const result = await insert(link);
        // PostgreSQL's unique constraint also handles concurrent inserts.
        if (result.error?.code !== "23505" ||
            !(/Key \(link\)=/.test(result.error.details ?? "") ||
              /"[^"]*rooms[^"]*link[^"]*"/.test(result.error.message ?? ""))) {
            return result;
        }
    }
    throw new Error("Unable to allocate a unique room link");
}
