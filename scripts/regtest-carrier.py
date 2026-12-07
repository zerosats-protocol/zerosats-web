"""Narrow web bridge to the validator's existing regtest transaction helpers."""
import json
import sys
from pathlib import Path


def run(request):
    validator = Path(request["validatorDir"])
    sys.path.insert(0, str(validator / "scripts"))
    import stage_c_regtest as carriers

    rpc = carriers.rpc_factory(request["rpcUrl"], Path(request["cookiePath"]))
    fixture = Path(request["fixtureDir"])
    action = request["action"]
    if action == "save-all-blocks":
        tip = rpc("getblockcount")
        blocks = []
        for height in range(tip + 1):
            block_hash = rpc("getblockhash", height)
            path = carriers.save_block(rpc, block_hash, height, fixture, "raw-active-chain")
            blocks.append({"height": height, "path": str(path)})
        return {"blocks": blocks, "tip": tip}

    label = "web-" + action
    if action == "mint":
        item = carriers.create_commit(rpc, label, request["payloadHex"], request["outputs"],
            request["minerAddress"], fixture, wallet=request["wallet"])
        commit_hash = rpc("generatetoaddress", 1, request["minerAddress"])[0]
        commit_height = rpc("getblockheader", commit_hash)["height"]
        carriers.save_block(rpc, commit_hash, commit_height, fixture, "raw-active-chain")
        carriers.create_reveal(rpc, item)
        reveal_hash = rpc("generatetoaddress", 1, request["minerAddress"])[0]
        reveal_height = rpc("getblockheader", reveal_hash)["height"]
        carriers.save_block(rpc, reveal_hash, reveal_height, fixture, "raw-active-chain")
    elif action == "transfer":
        item = carriers.create_commit(rpc, label, request["payloadHex"], request["outputs"],
            request["minerAddress"], fixture, utxo_override=request["commitUtxo"],
            wallet=request["wallet"], commit_value_override=request["outputs"][0]["sats"])
        commit_hash = rpc("generatetoaddress", 1, request["minerAddress"])[0]
        commit_height = rpc("getblockheader", commit_hash)["height"]
        carriers.save_block(rpc, commit_hash, commit_height, fixture, "raw-active-chain")
        carriers.create_reveal(rpc, item, request["feeUtxo"])
        reveal_hash = rpc("generatetoaddress", 1, request["minerAddress"])[0]
        reveal_height = rpc("getblockheader", reveal_hash)["height"]
        carriers.save_block(rpc, reveal_hash, reveal_height, fixture, "raw-active-chain")
    else:
        raise ValueError("unsupported carrier action")

    if rpc("getrawtransaction", item["reveal_txid"], True)["confirmations"] < 1:
        raise RuntimeError("carrier reveal is not confirmed")
    return {
        "commitTxid": item["txid"],
        "commitHeight": commit_height,
        "commitVsize": item["commit_vsize"],
        "revealTxid": item["reveal_txid"],
        "revealHeight": reveal_height,
        "revealVsize": item["reveal_vsize"],
        "commitConfirmed": True,
        "revealConfirmed": True,
        "testMempoolAccept": item["reveal_testmempoolaccept"],
    }


try:
    print(json.dumps(run(json.load(sys.stdin)), separators=(",", ":")))
except Exception as exc:
    print(json.dumps({"error": str(exc)}), file=sys.stderr)
    raise
