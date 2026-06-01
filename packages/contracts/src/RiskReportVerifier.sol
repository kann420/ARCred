// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IRiskReportVerifier} from "./interfaces/IRiskReportVerifier.sol";
import {ECDSA} from "./libraries/ECDSA.sol";
import {Owned} from "./utils/Owned.sol";

contract RiskReportVerifier is IRiskReportVerifier, Owned {
    uint256 public constant BPS = 10_000;

    string public constant NAME = "ArCredRiskReportVerifier";
    string public constant VERSION = "1";

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant RISK_REPORT_TYPEHASH = keccak256(
        "RiskReport(address signer,address agent,address borrower,bytes32 jobId,address token,uint256 receivableAmount,uint256 principal,uint256 fee,uint256 maxLtvBps,uint64 duration,uint64 expiresAt,bytes32 nonce)"
    );

    bytes32 private constant _HASHED_NAME = keccak256(bytes(NAME));
    bytes32 private constant _HASHED_VERSION = keccak256(bytes(VERSION));

    mapping(address => bool) public approvedSigners;
    mapping(address => mapping(bytes32 => bool)) public override usedNonces;
    mapping(bytes32 => bool) public override usedDigests;

    event SignerApprovalUpdated(address indexed signer, bool approved);
    event RiskReportConsumed(
        address indexed signer,
        bytes32 indexed nonce,
        bytes32 indexed digest,
        bytes32 jobId,
        address borrower,
        address agent
    );

    error InvalidReport();
    error SignerNotApproved(address signer);
    error RecoveredSignerMismatch(address expected, address recovered);
    error RiskReportExpired(uint64 expiresAt);
    error NonceAlreadyUsed(address signer, bytes32 nonce);
    error DigestAlreadyUsed(bytes32 digest);
    error RepaymentExceedsReceivable(uint256 repaymentDue, uint256 receivableAmount);
    error PrincipalExceedsLtv(uint256 principal, uint256 receivableAmount, uint256 maxLtvBps);

    constructor(address initialOwner, address initialSigner) Owned(initialOwner) {
        if (initialSigner != address(0)) {
            _setSigner(initialSigner, true);
        }
    }

    function setSigner(address signer, bool approved) external onlyOwner {
        _setSigner(signer, approved);
    }

    function domainSeparator() public view returns (bytes32) {
        return
            keccak256(abi.encode(EIP712_DOMAIN_TYPEHASH, _HASHED_NAME, _HASHED_VERSION, block.chainid, address(this)));
    }

    function hashRiskReport(RiskReport calldata report) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                RISK_REPORT_TYPEHASH,
                report.signer,
                report.agent,
                report.borrower,
                report.jobId,
                report.token,
                report.receivableAmount,
                report.principal,
                report.fee,
                report.maxLtvBps,
                report.duration,
                report.expiresAt,
                report.nonce
            )
        );

        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }

    function verify(RiskReport calldata report, bytes calldata signature)
        public
        view
        override
        returns (address signer, bytes32 digest)
    {
        _validateReportTerms(report);

        digest = hashRiskReport(report);
        signer = ECDSA.recover(digest, signature);

        if (signer != report.signer) {
            revert RecoveredSignerMismatch(report.signer, signer);
        }
        if (!approvedSigners[signer]) {
            revert SignerNotApproved(signer);
        }
    }

    function verifyAndConsume(RiskReport calldata report, bytes calldata signature)
        external
        override
        returns (address signer, bytes32 digest)
    {
        (signer, digest) = verify(report, signature);

        if (usedNonces[signer][report.nonce]) {
            revert NonceAlreadyUsed(signer, report.nonce);
        }
        if (usedDigests[digest]) {
            revert DigestAlreadyUsed(digest);
        }

        usedNonces[signer][report.nonce] = true;
        usedDigests[digest] = true;

        emit RiskReportConsumed(signer, report.nonce, digest, report.jobId, report.borrower, report.agent);
    }

    function _validateReportTerms(RiskReport calldata report) private view {
        if (
            report.signer == address(0) || report.agent == address(0) || report.borrower == address(0)
                || report.token == address(0) || report.jobId == bytes32(0) || report.receivableAmount == 0
                || report.principal == 0 || report.duration == 0 || report.nonce == bytes32(0) || report.maxLtvBps == 0
                || report.maxLtvBps > BPS
        ) {
            revert InvalidReport();
        }
        if (block.timestamp > report.expiresAt) {
            revert RiskReportExpired(report.expiresAt);
        }

        uint256 repaymentDue = report.principal + report.fee;
        if (repaymentDue > report.receivableAmount) {
            revert RepaymentExceedsReceivable(repaymentDue, report.receivableAmount);
        }
        if (report.principal * BPS > report.receivableAmount * report.maxLtvBps) {
            revert PrincipalExceedsLtv(report.principal, report.receivableAmount, report.maxLtvBps);
        }
    }

    function _setSigner(address signer, bool approved) private {
        if (signer == address(0)) {
            revert ZeroAddress();
        }

        approvedSigners[signer] = approved;
        emit SignerApprovalUpdated(signer, approved);
    }
}
