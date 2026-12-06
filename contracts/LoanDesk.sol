// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title LoanDesk - business loans written by a lender, spent only inside the lender's rules
/// @notice A lender (an organisation holding LENDER_ROLE) reviews an application off-chain, then funds a
///         loan here with its own rules: who may be paid, the cap per payment and an expiry. The money
///         sits in escrow and moves only to approved recipients. Suspicious activity locks the loan;
///         only that loan's lender can release it. The contract adds no interest
///         and no platform fee: the lender's terms are the whole deal.
contract LoanDesk is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant LENDER_ROLE = keccak256("LENDER_ROLE");
    bytes32 public constant SERVICE_ROLE = keccak256("SERVICE_ROLE");

    IERC20 public immutable token;

    struct Loan {
        bytes32 humanId; // the verified person (Self) behind the borrower
        address borrower;
        address lender;
        uint256 principal; // money put in escrow (shrinks to `spent` if the lender reclaims the rest)
        uint256 spent;
        uint256 repaid;
        uint256 perPaymentCap;
        uint64 expiry;
        uint32 instalments;
        bool locked;
    }

    uint256 public loanCount;
    mapping(uint256 => Loan) public loans; // ids start at 1
    mapping(uint256 => mapping(address => bool)) public allowedTo; // loanId => recipient
    mapping(uint256 => uint256) public lockEpoch; // bumps on every lock; a release signature covers one epoch
    mapping(bytes32 => uint256) public activeLoanOfHuman; // one open loan per verified person

    event LoanCreated(uint256 indexed loanId, bytes32 indexed humanId, address indexed borrower, address lender, uint256 principal, uint256 perPaymentCap, uint32 instalments, uint64 expiry);
    event RecipientSet(uint256 indexed loanId, address recipient, bool allowed);
    event Spent(uint256 indexed loanId, address indexed to, uint256 amount, address by);
    event Repaid(uint256 indexed loanId, address indexed payer, uint256 amount, uint256 owedAfter);
    event Locked(uint256 indexed loanId, address by, string reason);
    event Released(uint256 indexed loanId, address by);
    event Reclaimed(uint256 indexed loanId, uint256 amount);

    error NoLoan();
    error NotLender();
    error NotAllowed();
    error LoanLocked();
    error Expired();
    error BadAmount();
    error OverCap();
    error OverPrincipal();
    error NotBorrower();
    error HasOpenLoan();
    error BadSignature();
    error NotLocked();
    error StillActive();

    constructor(IERC20 token_, address admin, address service) {
        token = token_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(SERVICE_ROLE, service);
    }

    // ---------------------------------------------------------------- lender writes the rules

    /// @notice Fund a loan. The lender's tokens move into escrow now and can only go to `recipients`.
    function createLoan(
        bytes32 humanId,
        address borrower,
        uint256 principal,
        uint32 instalments,
        uint256 perPaymentCap,
        uint64 expiry,
        address[] calldata recipients
    ) external onlyRole(LENDER_ROLE) nonReentrant returns (uint256 loanId) {
        if (principal == 0 || perPaymentCap == 0 || perPaymentCap > principal || instalments == 0) revert BadAmount();
        if (expiry <= block.timestamp || recipients.length == 0 || borrower == address(0)) revert BadAmount();
        uint256 open = activeLoanOfHuman[humanId];
        if (open != 0 && !_finished(loans[open])) revert HasOpenLoan();

        token.safeTransferFrom(msg.sender, address(this), principal);
        loanId = ++loanCount;
        loans[loanId] = Loan(humanId, borrower, msg.sender, principal, 0, 0, perPaymentCap, expiry, instalments, false);
        activeLoanOfHuman[humanId] = loanId;
        for (uint256 i = 0; i < recipients.length; i++) {
            allowedTo[loanId][recipients[i]] = true;
            emit RecipientSet(loanId, recipients[i], true);
        }
        emit LoanCreated(loanId, humanId, borrower, msg.sender, principal, perPaymentCap, instalments, expiry);
    }

    function setRecipient(uint256 loanId, address recipient, bool allowed) external {
        if (msg.sender != _loan(loanId).lender) revert NotLender();
        allowedTo[loanId][recipient] = allowed;
        emit RecipientSet(loanId, recipient, allowed);
    }

    // ---------------------------------------------------------------- spending, always inside the rules

    /// @notice The borrower (or the WalletCard service on their behalf) pays an approved recipient.
    function spend(uint256 loanId, address to, uint256 amount) external nonReentrant {
        Loan storage l = _loan(loanId);
        if (msg.sender != l.borrower && !hasRole(SERVICE_ROLE, msg.sender)) revert NotBorrower();
        if (l.locked) revert LoanLocked();
        if (block.timestamp > l.expiry) revert Expired();
        if (!allowedTo[loanId][to]) revert NotAllowed();
        if (amount == 0) revert BadAmount();
        if (amount > l.perPaymentCap) revert OverCap();
        if (l.spent + amount > l.principal) revert OverPrincipal();
        l.spent += amount;
        token.safeTransfer(to, amount);
        emit Spent(loanId, to, amount, msg.sender);
    }

    /// @notice Pay back what was spent. Goes straight to the lender. Allowed even while locked.
    function repay(uint256 loanId, uint256 amount) external nonReentrant {
        Loan storage l = _loan(loanId);
        if (amount == 0 || amount > l.spent - l.repaid) revert BadAmount();
        l.repaid += amount;
        token.safeTransferFrom(msg.sender, l.lender, amount);
        emit Repaid(loanId, msg.sender, amount, l.spent - l.repaid);
    }

    // ---------------------------------------------------------------- lock and release

    /// @notice The loan's lender or the security agent freezes the money.
    function lock(uint256 loanId, string calldata reason) external {
        Loan storage l = _loan(loanId);
        if (msg.sender != l.lender && !hasRole(SERVICE_ROLE, msg.sender)) revert NotLender();
        if (l.locked) return;
        l.locked = true;
        lockEpoch[loanId] += 1;
        emit Locked(loanId, msg.sender, reason);
    }

    /// @notice Only the loan's lender can release. The service has no way to do this.
    function release(uint256 loanId) external {
        Loan storage l = _loan(loanId);
        if (msg.sender != l.lender) revert NotLender();
        _release(loanId, l);
    }

    /// @notice The lender signs the release message (no gas needed); anyone may deliver it.
    /// @dev The signature covers this contract, chain, loan and lock epoch, so it cannot be replayed.
    function releaseBySig(uint256 loanId, bytes calldata signature) external {
        Loan storage l = _loan(loanId);
        if (ECDSA.recover(MessageHashUtils.toEthSignedMessageHash(releaseHash(loanId)), signature) != l.lender) revert BadSignature();
        _release(loanId, l);
    }

    function releaseHash(uint256 loanId) public view returns (bytes32) {
        return keccak256(abi.encodePacked("WalletCard:release", address(this), block.chainid, loanId, lockEpoch[loanId]));
    }

    function _release(uint256 loanId, Loan storage l) internal {
        if (!l.locked) revert NotLocked();
        l.locked = false;
        emit Released(loanId, msg.sender);
    }

    /// @notice The lender takes back unspent money once the loan is locked or expired.
    function reclaim(uint256 loanId) external nonReentrant {
        Loan storage l = _loan(loanId);
        if (msg.sender != l.lender) revert NotLender();
        if (!l.locked && block.timestamp <= l.expiry) revert StillActive();
        uint256 left = l.principal - l.spent;
        if (left == 0) revert BadAmount();
        l.principal = l.spent;
        token.safeTransfer(l.lender, left);
        emit Reclaimed(loanId, left);
    }

    // ---------------------------------------------------------------- views

    function owed(uint256 loanId) external view returns (uint256) {
        Loan storage l = loans[loanId];
        return l.spent - l.repaid;
    }

    function unspent(uint256 loanId) external view returns (uint256) {
        Loan storage l = loans[loanId];
        return l.principal - l.spent;
    }

    function _finished(Loan storage l) internal view returns (bool) {
        return l.principal == l.spent && l.repaid == l.spent;
    }

    function _loan(uint256 loanId) internal view returns (Loan storage l) {
        l = loans[loanId];
        if (l.borrower == address(0)) revert NoLoan();
    }
}
