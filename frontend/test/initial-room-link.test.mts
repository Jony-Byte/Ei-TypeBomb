import assert from "node:assert/strict";
import { test } from "node:test";
import { insertWithInitialRoomLink } from "../lib/room/initial-link";
import { validateLink } from "../lib/auth/validator";

test("generated links contain eight URL-safe characters", async () => {
    for (let i = 0; i < 100; i++) {
        const result = await insertWithInitialRoomLink(async (link) => ({ link, error: null }));
        assert.match(result.link, /^[A-Za-z0-9-]{8}$/);
        assert.equal(validateLink(result.link), null);
    }
});

test("reserved paths and duplicate links are skipped", async () => {
    const links = ["SIGN-OUT", "Abc-1234", "Xyz-5678"];
    // Use an actual reserved path from the existing validator.
    links[0] = "SIGN-UP";
    const attempts: string[] = [];
    const result = await insertWithInitialRoomLink(async (link) => {
        attempts.push(link);
        return { link, error: attempts.length === 1
            ? { code: "23505", details: "Key (link)=(Abc-1234) already exists." }
            : null };
    }, undefined, () => links.shift()!);
    assert.deepEqual(attempts, ["Abc-1234", "Xyz-5678"]);
    assert.equal(result.link, "Xyz-5678");
});

test("explicit links and unrelated errors are not retried", async () => {
    let calls = 0;
    const error = { code: "23505", details: "Key (id)=(uuid) already exists." };
    const result = await insertWithInitialRoomLink(async (link) => {
        calls++;
        return { link, error };
    }, undefined, () => "Abc-1234");
    assert.equal(result.error, error);
    assert.equal(calls, 1);
    const explicit = await insertWithInitialRoomLink(async (link) => ({ link, error }), "custom-link");
    assert.equal(explicit.link, "custom-link");
});

test("persistent collisions are bounded", async () => {
    let calls = 0;
    await assert.rejects(insertWithInitialRoomLink(async () => {
        calls++;
        return { error: { code: "23505", details: "Key (link)=(Abc-1234) already exists." } };
    }, undefined, () => "Abc-1234"), /Unable to allocate/);
    assert.equal(calls, 10);
});
