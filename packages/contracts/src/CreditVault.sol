// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ICreditVault} from "./interfaces/ICreditVault.sol";
import {IERC20} from "./interfaces/IERC20.sol";
import {IJobReceivableManager} from "./interfaces/IJobReceivableManager.sol";
import {IRiskReportVerifier} from "./interfaces/IRiskReportVerifier.sol";
import {SafeTransferLib} from "./libraries/SafeTransferLib.sol";
import {Owned} from "./utils/Owned.sol";
import {ReentrancyGuard} from "./utils/ReentrancyGuard.sol";

contract CreditVault is ICreditVault, Owned, ReentrancyGuard {
    using SafeTransferLib for IERC20;

    IERC20 public immutable asset;
    IJobReceivableManager public immutable receivableManager;
    IRiskReportVerifier public immutable riskReportVerifier;

    uint256 public totalShares;
    uint256 public totalPrincipalOutstanding;
    uint256 public totalRepaymentExpected;

    mapping(address => uint256) public shareBalanceOf;
    mapping(bytes32 => Loan) private _loans;

    event Deposit(address indexed caller, address indexed owner, uint256 assets, uint256 shares);
    event Withdraw(
        address indexed caller, address indexed receiver, address indexed owner, uint256 assets, uint256 shares
    );
    event ReceivableFinanced(
        bytes32 indexed jobId,
        address indexed borrower,
        address indexed agent,
        uint256 principal,
        uint256 fee,
        uint64 dueAt,
        bytes32 riskDigest,
        address riskSigner
    );
    event RepaymentRecorded(bytes32 indexed jobId, uint256 amount, LoanStatus previousStatus);
    event LoanDefaulted(bytes32 indexed jobId, uint256 principal, uint256 fee, uint64 dueAt);

    error InvalidVaultParameter();
    error ZeroAmount();
    error ZeroShares();
    error InsufficientShares(address owner, uint256 shares, uint256 requested);
    error InsufficientAvailableLiquidity(uint256 available, uint256 requested);
    error BorrowerMismatch(address expected, address actual);
    error TokenMismatch(address expected, address actual);
    error ReceivableMismatch();
    error InvalidReceivableStatus(bytes32 jobId, IJobReceivableManager.ReceivableStatus status);
    error LoanAlreadyExists(bytes32 jobId);
    error LoanNotActive(bytes32 jobId, LoanStatus status);
    error RepaymentAmountMismatch(uint256 expected, uint256 actual);
    error UnauthorizedRepaymentCaller(address caller);
    error NotPastDue(bytes32 jobId, uint64 dueAt);
    error DueAtOverflow();

    constructor(
        address initialOwner,
        IERC20 asset_,
        IJobReceivableManager receivableManager_,
        IRiskReportVerifier riskReportVerifier_
    ) Owned(initialOwner) {
        if (
            address(asset_) == address(0) || address(receivableManager_) == address(0)
                || address(riskReportVerifier_) == address(0)
        ) {
            revert InvalidVaultParameter();
        }

        asset = asset_;
        receivableManager = receivableManager_;
        riskReportVerifier = riskReportVerifier_;
    }

    function deposit(uint256 assets) external nonReentrant returns (uint256 shares) {
        shares = _deposit(assets, msg.sender);
    }

    function deposit(uint256 assets, address receiver) external nonReentrant returns (uint256 shares) {
        shares = _deposit(assets, receiver);
    }

    function withdraw(uint256 assets) external nonReentrant returns (uint256 shares) {
        shares = _withdraw(assets, msg.sender, msg.sender);
    }

    function withdraw(uint256 assets, address receiver) external nonReentrant returns (uint256 shares) {
        shares = _withdraw(assets, receiver, msg.sender);
    }

    function redeem(uint256 shares) external nonReentrant returns (uint256 assets) {
        assets = _redeem(shares, msg.sender, msg.sender);
    }

    function redeem(uint256 shares, address receiver) external nonReentrant returns (uint256 assets) {
        assets = _redeem(shares, receiver, msg.sender);
    }

    function financeReceivable(IRiskReportVerifier.RiskReport calldata report, bytes calldata signature)
        external
        nonReentrant
        returns (bytes32 riskDigest)
    {
        if (report.borrower != msg.sender) {
            revert BorrowerMismatch(report.borrower, msg.sender);
        }
        if (report.token != address(asset)) {
            revert TokenMismatch(address(asset), report.token);
        }
        if (_loans[report.jobId].status != LoanStatus.None) {
            revert LoanAlreadyExists(report.jobId);
        }

        (address riskSigner, bytes32 digest) = riskReportVerifier.verifyAndConsume(report, signature);
        IJobReceivableManager.Receivable memory receivable = receivableManager.getReceivable(report.jobId);

        if (receivable.status != IJobReceivableManager.ReceivableStatus.Approved) {
            revert InvalidReceivableStatus(report.jobId, receivable.status);
        }
        if (
            receivable.agent != report.agent || receivable.token != report.token
                || receivable.approvedAmount != report.receivableAmount
        ) {
            revert ReceivableMismatch();
        }

        uint256 available = availableAssets();
        if (available < report.principal) {
            revert InsufficientAvailableLiquidity(available, report.principal);
        }

        uint256 dueAt256 = block.timestamp + report.duration;
        if (dueAt256 > type(uint64).max) {
            revert DueAtOverflow();
        }
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 dueAt = uint64(dueAt256);

        receivableManager.markFinanced(
            report.jobId, address(this), report.borrower, report.principal, report.fee, dueAt
        );

        uint256 repaymentDue = report.principal + report.fee;
        _loans[report.jobId] = Loan({
            jobId: report.jobId,
            borrower: report.borrower,
            agent: report.agent,
            riskSigner: riskSigner,
            principal: report.principal,
            fee: report.fee,
            repaidAmount: 0,
            financedAt: uint64(block.timestamp),
            dueAt: dueAt,
            riskDigest: digest,
            status: LoanStatus.Active
        });

        totalPrincipalOutstanding += report.principal;
        totalRepaymentExpected += repaymentDue;

        asset.safeTransfer(report.borrower, report.principal);

        emit ReceivableFinanced(
            report.jobId, report.borrower, report.agent, report.principal, report.fee, dueAt, digest, riskSigner
        );

        riskDigest = digest;
    }

    function recordRepayment(bytes32 jobId, uint256 amount) external override nonReentrant {
        if (msg.sender != address(receivableManager)) {
            revert UnauthorizedRepaymentCaller(msg.sender);
        }

        Loan storage loan = _loans[jobId];
        LoanStatus previousStatus = loan.status;
        if (previousStatus != LoanStatus.Active && previousStatus != LoanStatus.Defaulted) {
            revert LoanNotActive(jobId, previousStatus);
        }

        uint256 repaymentDue = loan.principal + loan.fee;
        if (amount != repaymentDue) {
            revert RepaymentAmountMismatch(repaymentDue, amount);
        }

        if (previousStatus == LoanStatus.Active) {
            totalPrincipalOutstanding -= loan.principal;
            totalRepaymentExpected -= repaymentDue;
        }

        loan.repaidAmount = amount;
        loan.status = LoanStatus.Repaid;

        emit RepaymentRecorded(jobId, amount, previousStatus);
    }

    function markDefaulted(bytes32 jobId) external nonReentrant {
        Loan storage loan = _loans[jobId];
        if (loan.status != LoanStatus.Active) {
            revert LoanNotActive(jobId, loan.status);
        }
        if (block.timestamp <= loan.dueAt) {
            revert NotPastDue(jobId, loan.dueAt);
        }

        loan.status = LoanStatus.Defaulted;
        totalPrincipalOutstanding -= loan.principal;
        totalRepaymentExpected -= loan.principal + loan.fee;

        receivableManager.markDefaulted(jobId);

        emit LoanDefaulted(jobId, loan.principal, loan.fee, loan.dueAt);
    }

    function getLoan(bytes32 jobId) external view override returns (Loan memory) {
        return _loans[jobId];
    }

    function availableAssets() public view returns (uint256) {
        return asset.balanceOf(address(this));
    }

    function totalAssets() public view returns (uint256) {
        return availableAssets() + totalPrincipalOutstanding;
    }

    function previewDeposit(uint256 assets) public view returns (uint256) {
        uint256 supply = totalShares;
        uint256 total = totalAssets();
        if (supply == 0 || total == 0) {
            return assets;
        }
        return assets * supply / total;
    }

    function previewWithdraw(uint256 assets) public view returns (uint256) {
        uint256 supply = totalShares;
        uint256 total = totalAssets();
        if (supply == 0 || total == 0) {
            return 0;
        }
        return (assets * supply + total - 1) / total;
    }

    function previewRedeem(uint256 shares) public view returns (uint256) {
        uint256 supply = totalShares;
        if (supply == 0) {
            return 0;
        }
        return shares * totalAssets() / supply;
    }

    function _deposit(uint256 assets, address receiver) private returns (uint256 shares) {
        if (receiver == address(0)) {
            revert InvalidVaultParameter();
        }
        if (assets == 0) {
            revert ZeroAmount();
        }

        shares = previewDeposit(assets);
        if (shares == 0) {
            revert ZeroShares();
        }

        totalShares += shares;
        shareBalanceOf[receiver] += shares;

        asset.safeTransferFrom(msg.sender, address(this), assets);

        emit Deposit(msg.sender, receiver, assets, shares);
    }

    function _withdraw(uint256 assets, address receiver, address shareOwner) private returns (uint256 shares) {
        if (receiver == address(0)) {
            revert InvalidVaultParameter();
        }
        if (assets == 0) {
            revert ZeroAmount();
        }

        uint256 available = availableAssets();
        if (available < assets) {
            revert InsufficientAvailableLiquidity(available, assets);
        }

        shares = previewWithdraw(assets);
        _burnShares(shareOwner, shares);

        asset.safeTransfer(receiver, assets);

        emit Withdraw(msg.sender, receiver, shareOwner, assets, shares);
    }

    function _redeem(uint256 shares, address receiver, address shareOwner) private returns (uint256 assets) {
        if (receiver == address(0)) {
            revert InvalidVaultParameter();
        }
        if (shares == 0) {
            revert ZeroShares();
        }

        assets = previewRedeem(shares);
        uint256 available = availableAssets();
        if (available < assets) {
            revert InsufficientAvailableLiquidity(available, assets);
        }

        _burnShares(shareOwner, shares);

        asset.safeTransfer(receiver, assets);

        emit Withdraw(msg.sender, receiver, shareOwner, assets, shares);
    }

    function _burnShares(address shareOwner, uint256 shares) private {
        if (shares == 0) {
            revert ZeroShares();
        }

        uint256 balance = shareBalanceOf[shareOwner];
        if (balance < shares) {
            revert InsufficientShares(shareOwner, balance, shares);
        }

        unchecked {
            shareBalanceOf[shareOwner] = balance - shares;
            totalShares -= shares;
        }
    }
}
