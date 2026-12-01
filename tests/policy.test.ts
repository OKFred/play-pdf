import { createPolicy } from "../src/policy";
import { spawnSync } from "node:child_process";
import path from "node:path";

describe("CIDR policy", () => {
    it("refuses to start production without the container network setup", () => {
        const run = spawnSync(process.execPath, [path.join(__dirname, "../dist/index.js")], {
            env: { ...process.env, NODE_ENV: "production", PDF_WORKER_ISOLATED: "" },
            encoding: "utf8", timeout: 5000,
        });
        expect(run.status).toBe(1);
        expect(run.stderr).toContain("container entrypoint");
    });
    it.each([
        ["IPV4_CIDR_BLACKLIST", "10.0.0.0/33"], ["IPV4_CIDR_BLACKLIST", "::1/128"],
        ["IPV6_CIDR_BLACKLIST", "127.0.0.1/32"], ["IPV6_CIDR_BLACKLIST", "::1"],
        ["IPV4_CIDR_BLACKLIST", "192.0.2.0/24,"], ["IPV6_CIDR_BLACKLIST", "fe80::1%lo/64"],
    ])("reports invalid %s value %s", (key, value) => {
        expect(() => createPolicy({ [key]: value })).toThrow(key);
    });
    it("checks both families, prefix boundaries, mapped IPv4 and empty lists", async () => {
        const guard = createPolicy({ IPV4_CIDR_BLACKLIST: " 192.0.2.0/25 , 198.51.100.17/32 ",
            IPV6_CIDR_BLACKLIST: "2001:db8:abcd::/48" });
        for (const address of ["192.0.2.127", "[::ffff:c000:201]", "198.51.100.17", "2001:db8:abcd::f"]) {
            await expect(guard(address)).rejects.toMatchObject({ status: 403 });
        }
        await expect(guard("192.0.2.128")).resolves.toEqual(["192.0.2.128"]);
        await expect(guard("[2001:db8:abce::1]")).resolves.toEqual(["2001:db8:abce::1"]);
        await expect(createPolicy({ IPV4_CIDR_BLACKLIST: " " })("127.0.0.1")).resolves.toEqual(["127.0.0.1"]);
    });
    it("checks all answers on every lookup, including a changed DNS answer", async () => {
        const answers = jest.fn().mockResolvedValueOnce(["127.0.0.1"]).mockResolvedValueOnce(["127.0.0.1", "2001:db8::1"]);
        const policy = createPolicy({ IPV6_CIDR_BLACKLIST: "2001:db8::/32" }, answers);
        await expect(policy("fixture.test")).resolves.toEqual(["127.0.0.1"]);
        await expect(policy("fixture.test")).rejects.toMatchObject({status: 403});
        expect(answers).toHaveBeenCalledTimes(2);
    });
    it.each([async () => [], async () => { throw new Error("resolver unavailable"); }])("fails closed on lookup errors", async lookup => {
        await expect(createPolicy({}, lookup)("fixture.test")).rejects.toMatchObject({ status: 502 });
    });
});
