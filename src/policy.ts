import { Resolver } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

export class EgressError extends Error {
    constructor(readonly status: 403 | 502) {
        super(status === 403 ? "Destination blocked by network policy" : "Destination lookup or connection failed");
    }
}

export type ResolveAll = (host: string) => Promise<string[]>;

async function resolveAll(host: string): Promise<string[]> {
    const resolver = new Resolver({ timeout: 2000, tries: 2 });
    const records = (p: Promise<string[]>) => p.catch((err: NodeJS.ErrnoException) => {
        if (err.code === "ENODATA" || err.code === "ENOTFOUND") return [];
        throw err;
    });
    const [v4, v6] = await Promise.all([records(resolver.resolve4(host)), records(resolver.resolve6(host))]);
    return [...v4, ...v6];
}

export function createPolicy(env: NodeJS.ProcessEnv, resolve: ResolveAll = resolveAll) {
    function rules(key: string, family: 4 | 6) {
        const value = env[key]?.trim();
        if (!value) return [];
        return value.split(",").map(entry => {
            const [address, length, ...extra] = entry.trim().split("/");
            if (isIP(address) !== family || address.includes("%") || !/^(0|[1-9]\d*)$/.test(length || "") ||
                Number(length) > (family === 4 ? 32 : 128) || extra.length) {
                throw new Error("Invalid CIDR in " + key);
            }
            return ipaddr.parseCIDR(entry.trim());
        });
    }
    const v4 = rules("IPV4_CIDR_BLACKLIST", 4);
    const v6 = rules("IPV6_CIDR_BLACKLIST", 6);
    return async (hostname: string): Promise<string[]> => {
        const host = hostname.replace(/^\[|\]$/g, "");
        let addresses: string[];
        try {
            addresses = isIP(host) ? [host] : await resolve(host);
            if (!addresses.length || addresses.some(ip => !isIP(ip) || ip.includes("%"))) throw new Error();
        } catch {
            throw new EgressError(502);
        }
        return [...new Set(addresses.map(raw => {
            const ip = ipaddr.process(raw);
            const denied = ip.kind() === "ipv4" ? v4 : v6;
            if (denied.some(rule => ip.match(rule))) throw new EgressError(403);
            return ip.toString();
        }))];
    };
}

export type Policy = ReturnType<typeof createPolicy>;
