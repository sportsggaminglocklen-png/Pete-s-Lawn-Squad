#include "GridironPlayerController.h"

#include "Engine/LocalPlayer.h"
#include "Engine/World.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "GridironBall.h"
#include "GridironBroadcastCamera.h"
#include "GridironPlayer.h"
#include "GridironPracticeGameMode.h"
#include "InputAction.h"
#include "InputActionValue.h"
#include "InputCoreTypes.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"

AGridironPlayerController::AGridironPlayerController()
{
	bAutoManageActiveCameraTarget = false; // the broadcast camera is always the view
}

void AGridironPlayerController::BeginPlay()
{
	Super::BeginPlay();
	if (IsLocalController())
	{
		SetInputMode(FInputModeGameOnly());
		Camera = GetWorld()->SpawnActor<AGridironBroadcastCamera>();
	}
}

void AGridironPlayerController::SetupInputComponent()
{
	if (!InputComponent)
	{
		InputComponent = NewObject<UEnhancedInputComponent>(this, TEXT("GridironInput"));
		InputComponent->RegisterComponent();
	}
	Super::SetupInputComponent();

	auto MakeAction = [this](const TCHAR* Name, EInputActionValueType Type)
	{
		UInputAction* Action = NewObject<UInputAction>(this, Name);
		Action->ValueType = Type;
		return Action;
	};
	MoveAction = MakeAction(TEXT("GridironMove"), EInputActionValueType::Axis2D);
	SprintAction = MakeAction(TEXT("GridironSprint"), EInputActionValueType::Boolean);
	SprintAction->bConsumeInput = false; // the Game Animation Sample character handles its own sprint key
	ThrowAction = MakeAction(TEXT("GridironThrow"), EInputActionValueType::Boolean);
	ResetAction = MakeAction(TEXT("GridironReset"), EInputActionValueType::Boolean);

	Mapping = NewObject<UInputMappingContext>(this, TEXT("GridironMapping"));
	// Keys only produce X, so forward/back is swizzled onto Y. Y is downfield, X is right.
	auto MapMoveKey = [this](const FKey& Key, bool bVertical, bool bNegative)
	{
		FEnhancedActionKeyMapping& Entry = Mapping->MapKey(MoveAction, Key);
		if (bNegative)
		{
			Entry.Modifiers.Add(NewObject<UInputModifierNegate>(Mapping));
		}
		if (bVertical)
		{
			Entry.Modifiers.Add(NewObject<UInputModifierSwizzleAxis>(Mapping));
		}
	};
	MapMoveKey(EKeys::W, true, false);
	MapMoveKey(EKeys::S, true, true);
	MapMoveKey(EKeys::D, false, false);
	MapMoveKey(EKeys::A, false, true);
	Mapping->MapKey(MoveAction, EKeys::Gamepad_Left2D).Modifiers.Add(NewObject<UInputModifierDeadZone>(Mapping));
	Mapping->MapKey(SprintAction, EKeys::LeftShift);
	Mapping->MapKey(SprintAction, EKeys::Gamepad_RightTrigger);
	Mapping->MapKey(ThrowAction, EKeys::SpaceBar);
	Mapping->MapKey(ThrowAction, EKeys::Gamepad_FaceButton_Bottom);
	Mapping->MapKey(ResetAction, EKeys::R);
	Mapping->MapKey(ResetAction, EKeys::Gamepad_FaceButton_Top);

	// Priority puts these above the pawn's own mappings, so one key press never drives both.
	if (UEnhancedInputLocalPlayerSubsystem* Input = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(GetLocalPlayer()))
	{
		Input->AddMappingContext(Mapping, 100);
	}

	UEnhancedInputComponent* Bindings = CastChecked<UEnhancedInputComponent>(InputComponent);
	Bindings->BindAction(MoveAction, ETriggerEvent::Triggered, this, &AGridironPlayerController::OnMove);
	Bindings->BindAction(SprintAction, ETriggerEvent::Started, this, &AGridironPlayerController::OnSprintStarted);
	Bindings->BindAction(SprintAction, ETriggerEvent::Completed, this, &AGridironPlayerController::OnSprintEnded);
	Bindings->BindAction(ThrowAction, ETriggerEvent::Started, this, &AGridironPlayerController::OnThrow);
	Bindings->BindAction(ResetAction, ETriggerEvent::Started, this, &AGridironPlayerController::OnResetDrill);
}

void AGridironPlayerController::PlayerTick(float DeltaTime)
{
	Super::PlayerTick(DeltaTime);

	APawn* Runner = GetPawn();
	if (Camera)
	{
		Camera->SetSubject(Runner);
		// The sample character brings its own camera; keep ours in charge.
		if (GetViewTarget() != Camera.Get())
		{
			SetViewTarget(Camera);
		}
	}

	constexpr double PickUpReach = 110;
	if (Runner && Ball && Ball->CanBePickedUp() && FVector::Dist2D(Runner->GetActorLocation(), Ball->GetActorLocation()) < PickUpReach)
	{
		Ball->PickUp(Runner);
	}
}

void AGridironPlayerController::UpdateRotation(float DeltaTime)
{
	// The camera is not player-steered, so "forward" always means up the screen.
	const FRotator Heading(0, Camera ? Camera->GetActorRotation().Yaw : 0.0, 0);
	SetControlRotation(Heading);
	if (APawn* Runner = GetPawn())
	{
		Runner->FaceRotation(Heading, DeltaTime);
	}
}

void AGridironPlayerController::SetBall(AGridironBall* NewBall)
{
	Ball = NewBall;
}

AGridironBall* AGridironPlayerController::GetBall() const
{
	return Ball;
}

void AGridironPlayerController::CutCamera()
{
	if (Camera)
	{
		Camera->Cut();
	}
}

void AGridironPlayerController::OnMove(const FInputActionValue& Value)
{
	if (APawn* Runner = GetPawn())
	{
		const FVector2D Stick = Value.Get<FVector2D>();
		const FRotationMatrix Axes(FRotator(0, GetControlRotation().Yaw, 0));
		Runner->AddMovementInput(Axes.GetUnitAxis(EAxis::X), Stick.Y);
		Runner->AddMovementInput(Axes.GetUnitAxis(EAxis::Y), Stick.X);
	}
}

void AGridironPlayerController::OnSprintStarted()
{
	if (AGridironPlayer* Runner = Cast<AGridironPlayer>(GetPawn()))
	{
		Runner->SetSprinting(true);
	}
}

void AGridironPlayerController::OnSprintEnded()
{
	if (AGridironPlayer* Runner = Cast<AGridironPlayer>(GetPawn()))
	{
		Runner->SetSprinting(false);
	}
}

void AGridironPlayerController::OnThrow()
{
	if (Ball && Ball->IsHeldBy(GetPawn()))
	{
		Ball->Throw();
	}
}

void AGridironPlayerController::OnResetDrill()
{
	if (AGridironPracticeGameMode* Practice = GetWorld()->GetAuthGameMode<AGridironPracticeGameMode>())
	{
		Practice->ResetDrill(this);
	}
}
